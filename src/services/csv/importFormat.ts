/**
 * CSV 取り込みのフォーマット判定と行パース (docs/specs/csv-import.md)。
 * 入口は2種類: 本アプリの書き出しCSV(バックアップ復元) と Google Takeout(店名/URL/メモ)。
 * すべて I/O を持たない純関数で、UI/リポジトリ/テストから共有する。
 */

import { parseDraftForm, withoutPhotos } from "@/domain/draft";
import type { BusinessStatus, DraftForm } from "@/domain/models";

import { parsePinRecords, parsePinRelease, type PinRecord, type PinRelease } from "@/domain/pins";

import { parseUrlLabels, type UrlLabels } from "@/domain/urlLabels";
import type { BundlePhoto } from "@/services/backup/bundle";

import { unescapeFormula } from "./csv";

/** Takeout 取り込み時の列マッピング。対象フィールド → CSV のヘッダ名。 */
export type ImportColumnMapping = {
  name?: string;
  url?: string;
  note?: string;
};

export const NAME_HEADERS = ["title", "タイトル", "名前", "name", "店名"];
export const URL_HEADERS = ["url", "リンク", "link", "source_url"];
export const NOTE_HEADERS = ["note", "メモ", "コメント", "comment", "memo"];

function lowerSet(headers: string[]): Set<string> {
  return new Set(headers.map((h) => h.trim().toLowerCase()));
}

/** Takeout 向けの列自動推定。 */
export function detectMapping(headers: string[]): ImportColumnMapping {
  const find = (candidates: string[]) =>
    headers.find((h) => candidates.includes(h.trim().toLowerCase()));
  return { name: find(NAME_HEADERS), url: find(URL_HEADERS), note: find(NOTE_HEADERS) };
}

// 書き出しCSVを見分けるための署名列(本アプリ固有で Takeout には無い)。
const BACKUP_SIGNATURE = ["name", "source_url", "personal_rating"];

/** 本アプリの書き出しCSV(バックアップ)形式か。 */
export function looksLikeBackup(headers: string[]): boolean {
  const set = lowerSet(headers);
  return BACKUP_SIGNATURE.every((h) => set.has(h));
}

/** Google Takeout 等の一般CSV(店名 or URL 列がある)か。バックアップ形式は除く。 */
export function looksLikeTakeout(headers: string[]): boolean {
  if (looksLikeBackup(headers)) return false;
  const mapping = detectMapping(headers);
  return !!mapping.name || !!mapping.url;
}

/** バックアップ1行の正規化済みレコード。 */
export interface BackupRecord {
  name: string;
  sourceUrl?: string;
  extraUrls: string[];
  genres: string[];
  areas: string[];
  tags: string[];
  /** 所属リスト名。リスト導入前の書き出しには列が無く、空になる。 */
  lists: string[];
  address?: string;
  nearestStation?: string;
  priceRange?: string;
  memo?: string;
  phone?: string;
  nickname?: string;
  emoji?: string;
  urlLabels?: UrlLabels;
  businessStatus?: BusinessStatus;
  pinnedAt?: string;
  pinRelease?: PinRelease;
  pins: PinRecord[];
  desireLevel: number;
  favorite: boolean;
  personalRating: number;
  hallOfFame: boolean;
  visited: boolean;
  visitCount: number;
  archived: boolean;
  createdAt?: string;
  lastVisitedAt?: string;
}

function splitList(value: string | undefined): string[] {
  return (value ?? "")
    .split("|")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}

function intOr(value: string | undefined, fallback: number): number {
  const n = Number.parseInt((value ?? "").trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function trimmedOrUndefined(value: string | undefined): string | undefined {
  const v = (value ?? "").trim();
  return v.length > 0 ? v : undefined;
}

/** 書き出しCSVの1行(ヘッダ名→値)をレコードへ。name が空なら null(取り込み不可)。 */
export function parseBackupRow(source: Record<string, string>): BackupRecord | null {
  const raw = unescapeRow(source);
  const name = (raw.name ?? "").trim();
  if (!name) return null;
  return {
    name,
    sourceUrl: trimmedOrUndefined(raw.source_url),
    extraUrls: splitList(raw.extra_urls),
    genres: splitList(raw.genres),
    areas: splitList(raw.areas),
    tags: splitList(raw.tags),
    lists: splitList(raw.lists),
    address: trimmedOrUndefined(raw.address),
    nearestStation: trimmedOrUndefined(raw.nearest_station),
    priceRange: trimmedOrUndefined(raw.price_range),
    memo: trimmedOrUndefined(raw.memo),
    phone: trimmedOrUndefined(raw.phone),
    nickname: trimmedOrUndefined(raw.nickname),
    emoji: trimmedOrUndefined(raw.emoji),
    urlLabels: parseUrlLabels(parseJson(raw.url_labels)),
    businessStatus: parseBusinessStatus(raw.business_status),
    pinnedAt: trimmedOrUndefined(raw.pinned_at),
    ...parsePinCell(raw.pins),
    desireLevel: clamp(intOr(raw.desire_level, 3), 1, 5),
    favorite: (raw.favorite ?? "").trim() === "1",
    personalRating: clamp(intOr(raw.personal_rating, 0), 0, 5),
    hallOfFame: (raw.hall_of_fame ?? "").trim() === "1",
    visited: (raw.visited ?? "").trim() === "1",
    visitCount: Math.max(0, intOr(raw.visit_count, 0)),
    archived: (raw.archived ?? "").trim() === "1",
    createdAt: trimmedOrUndefined(raw.created_at),
    lastVisitedAt: trimmedOrUndefined(raw.last_visited_at),
  };
}

function parsePinCell(value: string | undefined): Pick<BackupRecord, "pinRelease" | "pins"> {
  const data = parseJson(value);
  if (typeof data === "object" && data !== null) {
      const { normal, colors } = data as Record<string, unknown>;
      return {
        pinRelease: normal ? parsePinRelease(normal) : undefined,
        pins: parsePinRecords(colors),
      };
  }
  return { pins: [] };
}

/** 列が無い・空・壊れているときは、書かれていないものとして読む。 */
function parseJson(value: string | undefined): unknown {
  try {
    return JSON.parse(value ?? "");
  } catch {
    return undefined;
  }
}

/** 知らない値は「未設定」に倒す(候補から勝手に外さない)。 */
export function parseBusinessStatus(value: string | undefined): BusinessStatus | undefined {
  const status = (value ?? "").trim();
  return status === "closed" || status === "suspended" ? status : undefined;
}

/** 書き出しファイル(CSV・フルバックアップ)から読んだ下書き1件。 */
export interface BackupDraftRecord {
  id: string;
  memo?: string;
  urls: string[];
  sourceType?: string;
  listName?: string;
  form?: DraftForm;
  /** フルバックアップに同梱した画像の id。CSV には無い。 */
  imageId?: string;
  /** 2枚目以降の写真。CSV には無い。 */
  photos?: BundlePhoto[];
  createdAt?: string;
  updatedAt?: string;
}

/** 書き出し時の数式の無害化を元に戻す。 */
function unescapeRow(raw: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key, unescapeFormula(value ?? "")]),
  );
}

export function isDraftRow(raw: Record<string, string>): boolean {
  return (raw.row_type ?? "").trim() === "draft";
}

/** CSVの下書き行をレコードへ。元のIDが読めない行は照合できないため null。 */
export function parseBackupDraftRow(source: Record<string, string>): BackupDraftRecord | null {
  const raw = unescapeRow(source);
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw.draft_data ?? "");
    if (typeof parsed !== "object" || parsed === null) return null;
    data = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof data.id !== "string" || data.id.length === 0) return null;
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  return {
    id: data.id,
    memo: trimmedOrUndefined(raw.memo),
    urls: Array.isArray(data.urls)
      ? data.urls.filter((url): url is string => typeof url === "string")
      : [],
    sourceType: text(data.sourceType),
    listName: text(data.listName),
    form: withoutPhotos(parseDraftForm(data.form)),
    createdAt: trimmedOrUndefined(raw.created_at),
    updatedAt: text(data.updatedAt),
  };
}
