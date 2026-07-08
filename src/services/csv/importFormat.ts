/**
 * CSV 取り込みのフォーマット判定と行パース (docs/specs/csv-import.md)。
 * 入口は2種類: 本アプリの書き出しCSV(バックアップ復元) と Google Takeout(店名/URL/メモ)。
 * すべて I/O を持たない純関数で、UI/リポジトリ/テストから共有する。
 */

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
  /** リモート(http/https)のサムネイルのみ。ローカルファイルパスは復元先で無効なので落とす。 */
  thumbnailUrl?: string;
  genres: string[];
  areas: string[];
  tags: string[];
  address?: string;
  nearestStation?: string;
  priceRange?: string;
  memo?: string;
  desireLevel: number;
  favoriteLevel: number;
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

/** http(s) のURLのみ返す(ローカル file:// パスは復元先で無効なので捨てる)。 */
function remoteUrlOrUndefined(value: string | undefined): string | undefined {
  const v = (value ?? "").trim();
  return /^https?:\/\//i.test(v) ? v : undefined;
}

/** 書き出しCSVの1行(ヘッダ名→値)をレコードへ。name が空なら null(取り込み不可)。 */
export function parseBackupRow(raw: Record<string, string>): BackupRecord | null {
  const name = (raw.name ?? "").trim();
  if (!name) return null;
  return {
    name,
    sourceUrl: trimmedOrUndefined(raw.source_url),
    extraUrls: splitList(raw.extra_urls),
    thumbnailUrl: remoteUrlOrUndefined(raw.thumbnail_url),
    genres: splitList(raw.genres),
    areas: splitList(raw.areas),
    tags: splitList(raw.tags),
    address: trimmedOrUndefined(raw.address),
    nearestStation: trimmedOrUndefined(raw.nearest_station),
    priceRange: trimmedOrUndefined(raw.price_range),
    memo: trimmedOrUndefined(raw.memo),
    desireLevel: clamp(intOr(raw.desire_level, 3), 1, 5),
    favoriteLevel: clamp(intOr(raw.favorite_level, 0), 0, 5),
    personalRating: clamp(intOr(raw.personal_rating, 0), 0, 5),
    hallOfFame: (raw.hall_of_fame ?? "").trim() === "1",
    visited: (raw.visited ?? "").trim() === "1",
    visitCount: Math.max(0, intOr(raw.visit_count, 0)),
    archived: (raw.archived ?? "").trim() === "1",
    createdAt: trimmedOrUndefined(raw.created_at),
    lastVisitedAt: trimmedOrUndefined(raw.last_visited_at),
  };
}
