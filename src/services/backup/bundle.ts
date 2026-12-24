/**
 * フルバックアップのバンドル形式 (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * 画像(登録画像・訪問写真)を base64 で同梱した単一 JSON ファイル。ZIP 相当だが
 * 追加のネイティブ依存を持たず、シリアライズ/パースは純関数で単体テストできる。
 * ファイル書き出し/読み込みと画像の base64 化は services/backup/fullBackup.ts が担う。
 */

import {
  parsePinRecords,
  parsePinRelease,
  parsePinTypeRecords,
  type PinRecord,
  type PinRelease,
  type PinTypeRecord,
} from "@/domain/pins";

import { clampFocus } from "@/domain/photos";
import {
  readBundleDecisions,
  readBundleSetup,
  type BundleDecision,
  type BundleSetup,
} from "./setup";
import { parseUrlLabels, type UrlLabels } from "@/domain/urlLabels";

export const BUNDLE_APP = "nomiico";
export const BUNDLE_TYPE = "full-backup";
/**
 * 2: 下書き(drafts)と電話番号・営業状態・ピン留めを追加。
 * 3: 件数(counts)・色付きピン・複数の写真・愛称・絵文字・URLの名前・
 *    決めた履歴・リストや条件などの設定を追加。古い版のファイルもそのまま読める。
 */
export const BUNDLE_VERSION = 3;

/** 店舗写真の1枚。image は images マップの参照。 */
export interface BundlePhoto {
  image: string;
  focusX: number;
  focusY: number;
}

/** バンドル内の1店舗。visits とは restaurantRef(元ID)で結ぶ。 */
export interface BundleRestaurant {
  ref: string;
  name: string;
  sourceUrl?: string;
  extraUrls: string[];
  thumbnailImage?: string; // 表紙の image id。版2までの読み込みにも使う
  /** 全部の写真。先頭が表紙。版3から。 */
  photos?: BundlePhoto[];
  nickname?: string;
  emoji?: string;
  urlLabels?: UrlLabels;
  genres: string[];
  areas: string[];
  /** 所属リスト名(docs/specs/lists.md)。リスト導入前のバンドルには無い。 */
  lists?: string[];
  tags: string[];
  address?: string;
  nearestStation?: string;
  priceRange?: string;
  memo?: string;
  phone?: string;
  businessStatus?: string;
  pinnedAt?: string;
  pinRelease?: PinRelease;
  /** 色付きピン。版3から。 */
  pins?: PinRecord[];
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

/** バンドル内の1訪問記録。 */
export interface BundleVisit {
  restaurantRef: string;
  visitedAt: string;
  rating?: number;
  memo?: string;
  companion?: string;
  revisit?: string;
  /** この記録の元になった決定。版3から。 */
  decisionRef?: string;
  photoImage?: string; // 訪問写真の image id(images マップの参照)
  createdAt?: string;
}

/** バンドル内の1下書き(docs/specs/drafts.md D4)。ref は元の下書きIDで、再取り込みの照合に使う。 */
export interface BundleDraft {
  ref: string;
  memo?: string;
  urls: string[];
  sourceType?: string;
  image?: string; // 下書き画像の image id(images マップの参照)
  photos?: BundlePhoto[]; // 2枚目以降
  listName?: string;
  form?: unknown;
  createdAt: string;
  updatedAt?: string;
}

export interface BundleCounts {
  restaurants: number;
  visits: number;
  drafts: number;
  images: number;
}

export interface BackupBundle {
  app: string;
  type: string;
  version: number;
  exportedAt: string;
  restaurants: BundleRestaurant[];
  visits: BundleVisit[];
  /** バージョン1のバンドルには無い(下書き0件として扱う)。 */
  drafts?: BundleDraft[];
  /** 色付きピンの種類。どの店にも付いていない種類も戻す。版3から。 */
  pinTypes?: PinTypeRecord[];
  /** 決めた履歴。版3から。 */
  decisions?: BundleDecision[];
  /** リスト・保存した条件・表示の設定。版3から。 */
  setup?: BundleSetup;
  /** 書き出し時に読めず、同梱できなかった写真の枚数。 */
  missingImages?: number;
  /** 書き出し時の件数。途中で欠けたファイルを見分けるために使う。版3から。 */
  counts?: BundleCounts;
  /** image id → base64(データURIプレフィックス無し)。 */
  images: Record<string, string>;
}

export function serializeBundle(bundle: BackupBundle): string {
  return JSON.stringify(bundle);
}

/** テキストが本アプリのフルバックアップJSONらしいか(拡張子/中身の軽い判定)。 */
export function isBundleText(text: string): boolean {
  const head = text.slice(0, 200);
  return head.includes(`"${BUNDLE_TYPE}"`) && head.includes(`"${BUNDLE_APP}"`);
}

export function countBundle(bundle: Omit<BackupBundle, "counts">): BundleCounts {
  return {
    restaurants: bundle.restaurants.length,
    visits: bundle.visits.length,
    drafts: bundle.drafts?.length ?? 0,
    images: Object.keys(bundle.images).length,
  };
}

/** 復元を始められない理由。どれも端末のデータには触れずに止める。 */
export type BundleError = "broken" | "unsupported" | "inconsistent";

/** 復元は続けられるが、戻らないものの件数。 */
export interface BundleIssues {
  /** 店名が無い店。 */
  namelessRestaurants: number;
  /** 日付が読めない、または対応する店が無い記録。 */
  invalidVisits: number;
  invalidDrafts: number;
  /** 記録から参照されているのに、同梱されていないか読めない写真。 */
  brokenImages: number;
}

export type BundleValidation =
  | { ok: true; bundle: BackupBundle; issues: BundleIssues }
  | { ok: false; error: BundleError };

/**
 * フルバックアップの検証 (docs/specs/follow-up/data-protection.md SAFE02)。
 * 書き出した直後と復元の前の両方で使う。読めない行・写真は除き、その件数を issues に残す。
 */
export function validateBundle(text: string): BundleValidation {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "broken" };
  }
  if (!isRecord(data) || data.app !== BUNDLE_APP || data.type !== BUNDLE_TYPE) {
    return { ok: false, error: "broken" };
  }
  // 版の無いファイルは、版を書いていなかった頃のものとして読む。
  const version = data.version ?? 1;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: "broken" };
  }
  if (version > BUNDLE_VERSION) return { ok: false, error: "unsupported" };
  const { restaurants, visits, images } = data;
  const drafts = data.drafts ?? [];
  if (
    !Array.isArray(restaurants) ||
    !Array.isArray(visits) ||
    !Array.isArray(drafts) ||
    !isRecord(images)
  ) {
    return { ok: false, error: "broken" };
  }
  if (isRecord(data.counts)) {
    const actual = { restaurants, visits, drafts, images: Object.keys(images) };
    for (const [key, list] of Object.entries(actual)) {
      if (data.counts[key] !== list.length) return { ok: false, error: "inconsistent" };
    }
  }

  const refs = new Set<string>();
  for (const item of restaurants) {
    // 元IDが無い・重なっていると、どの店の記録か決められない。
    if (!isRecord(item) || typeof item.ref !== "string" || refs.has(item.ref)) {
      return { ok: false, error: "inconsistent" };
    }
    refs.add(item.ref);
  }

  const readable: Record<string, string> = {};
  for (const [id, value] of Object.entries(images)) {
    if (isBase64(value)) readable[id] = value;
  }
  let brokenImages = 0;
  const image = (id: unknown): string | undefined => {
    if (typeof id !== "string") return undefined;
    if (Object.hasOwn(readable, id)) return id;
    brokenImages += 1;
    return undefined;
  };
  const photos = (value: unknown): BundlePhoto[] | undefined =>
    Array.isArray(value)
      ? value.filter(isRecord).flatMap((item) => {
          const id = image(item.image);
          return id
            ? [{ image: id, focusX: clampFocus(item.focusX), focusY: clampFocus(item.focusY) }]
            : [];
        })
      : undefined;

  const validRestaurants = (restaurants as Record<string, unknown>[])
    .filter((item) => typeof item.name === "string" && item.name.trim().length > 0)
    .map((item) => {
      const all = photos(item.photos);
      return {
        ...readRestaurant(item),
        thumbnailImage: all ? all[0]?.image : image(item.thumbnailImage),
        photos: all,
      };
    });
  const validVisits = visits
    .filter(
      (item): item is Record<string, unknown> =>
        isRecord(item) &&
        typeof item.restaurantRef === "string" &&
        refs.has(item.restaurantRef) &&
        isDate(item.visitedAt),
    )
    .map((item) => ({ ...readVisit(item), photoImage: image(item.photoImage) }));
  const validDrafts = drafts
    .filter(isBundleDraft)
    .map((draft) => ({ ...draft, image: image(draft.image), photos: photos(draft.photos) }));

  return {
    ok: true,
    bundle: {
      app: BUNDLE_APP,
      type: BUNDLE_TYPE,
      version,
      exportedAt: isDate(data.exportedAt) ? data.exportedAt : "",
      restaurants: validRestaurants.map(compact),
      visits: validVisits.map(compact),
      drafts: validDrafts.map(compact),
      pinTypes: parsePinTypeRecords(data.pinTypes),
      ...(data.decisions !== undefined && { decisions: readBundleDecisions(data.decisions) }),
      ...(isRecord(data.setup) && { setup: readBundleSetup(data.setup) }),
      missingImages: typeof data.missingImages === "number" ? data.missingImages : 0,
      images: readable,
    },
    issues: {
      namelessRestaurants: restaurants.length - validRestaurants.length,
      invalidVisits: visits.length - validVisits.length,
      invalidDrafts: drafts.length - validDrafts.length,
      brokenImages,
    },
  };
}

/** バンドルJSONをパースして検証。壊れている/形式違いは null。 */
export function parseBundle(text: string): BackupBundle | null {
  const result = validateBundle(text);
  return result.ok ? result.bundle : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isBase64(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const date = (value: unknown) => (isDate(value) ? value : undefined);
const names = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const integer = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;

/** 未設定の項目は書かない(書き出したものと同じ形に戻す)。 */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

/** 型の合わない値は未設定として読み、復元の途中で止まらないようにする。 */
function readRestaurant(item: Record<string, unknown>): BundleRestaurant {
  return {
    ref: item.ref as string,
    name: item.name as string,
    sourceUrl: text(item.sourceUrl),
    extraUrls: names(item.extraUrls),
    genres: names(item.genres),
    areas: names(item.areas),
    lists: names(item.lists),
    tags: names(item.tags),
    address: text(item.address),
    nearestStation: text(item.nearestStation),
    priceRange: text(item.priceRange),
    memo: text(item.memo),
    phone: text(item.phone),
    nickname: text(item.nickname),
    emoji: text(item.emoji),
    urlLabels: parseUrlLabels(item.urlLabels),
    businessStatus: text(item.businessStatus),
    pinnedAt: date(item.pinnedAt),
    pinRelease: item.pinRelease ? parsePinRelease(item.pinRelease) : undefined,
    pins: parsePinRecords(item.pins),
    desireLevel: integer(item.desireLevel, 3),
    favorite: item.favorite === true,
    personalRating: integer(item.personalRating, 0),
    hallOfFame: item.hallOfFame === true,
    visited: item.visited === true,
    visitCount: Math.max(0, integer(item.visitCount, 0)),
    archived: item.archived === true,
    createdAt: date(item.createdAt),
    lastVisitedAt: date(item.lastVisitedAt),
  };
}

function readVisit(item: Record<string, unknown>): BundleVisit {
  return {
    restaurantRef: item.restaurantRef as string,
    visitedAt: item.visitedAt as string,
    rating: typeof item.rating === "number" ? item.rating : undefined,
    memo: text(item.memo),
    companion: text(item.companion),
    revisit: text(item.revisit),
    decisionRef: text(item.decisionRef),
    createdAt: date(item.createdAt),
  };
}

function isBundleDraft(value: unknown): value is BundleDraft {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Partial<BundleDraft>;
  return (
    typeof draft.ref === "string" &&
    typeof draft.createdAt === "string" &&
    Array.isArray(draft.urls) &&
    draft.urls.every((url) => typeof url === "string")
  );
}
