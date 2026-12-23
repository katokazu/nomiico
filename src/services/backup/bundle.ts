/**
 * フルバックアップのバンドル形式 (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * 画像(登録画像・訪問写真)を base64 で同梱した単一 JSON ファイル。ZIP 相当だが
 * 追加のネイティブ依存を持たず、シリアライズ/パースは純関数で単体テストできる。
 * ファイル書き出し/読み込みと画像の base64 化は services/backup/fullBackup.ts が担う。
 */

export const BUNDLE_APP = "nomiico";
export const BUNDLE_TYPE = "full-backup";
/** 2: 下書き(drafts)と電話番号・営業状態・ピン留めを追加。1 のファイルもそのまま読める。 */
export const BUNDLE_VERSION = 2;

/** バンドル内の1店舗。visits とは restaurantRef(元ID)で結ぶ。 */
export interface BundleRestaurant {
  ref: string;
  name: string;
  sourceUrl?: string;
  extraUrls: string[];
  thumbnailImage?: string; // ローカル登録画像の image id(images マップの参照)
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
  listName?: string;
  form?: unknown;
  createdAt: string;
  updatedAt?: string;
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
  /** 書き出し時に読めず、同梱できなかった写真の枚数。 */
  missingImages?: number;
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

/** バンドルJSONをパースして検証。壊れている/形式違いは null。 */
export function parseBundle(text: string): BackupBundle | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const b = data as Partial<BackupBundle>;
  if (b.app !== BUNDLE_APP || b.type !== BUNDLE_TYPE) return null;
  if (!Array.isArray(b.restaurants) || !Array.isArray(b.visits)) return null;
  if (typeof b.images !== "object" || b.images === null) return null;
  return {
    app: b.app,
    type: b.type,
    version: typeof b.version === "number" ? b.version : BUNDLE_VERSION,
    exportedAt: typeof b.exportedAt === "string" ? b.exportedAt : "",
    restaurants: b.restaurants as BundleRestaurant[],
    visits: b.visits as BundleVisit[],
    drafts: Array.isArray(b.drafts) ? b.drafts.filter(isBundleDraft) : [],
    missingImages: typeof b.missingImages === "number" ? b.missingImages : 0,
    images: b.images as Record<string, string>,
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
