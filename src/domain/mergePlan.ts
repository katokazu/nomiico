import { priceRangeLabel } from "./priceRange";
import type { BusinessStatus, Restaurant } from "./models";
import { coverFirst, mergePhotos, toPhoto, type RestaurantPhoto } from "./photos";
import { pruneUrlLabels, type UrlLabels } from "./urlLabels";
import { tryNormalizeUrl } from "./urlNormalize";

/**
 * 登録済み店舗同士の統合の差分 (docs/specs/save-and-browse.md A3)。
 * 足せるものは両方残し、どちらか一方しか持てない値が食い違うときだけ本人に選んでもらう。
 */

export type MergeField =
  | "name"
  | "thumbnailUrl"
  | "address"
  | "nearestStation"
  | "nickname"
  | "emoji"
  | "phone"
  | "priceRange"
  | "businessStatus"
  | "archived"
  | "desireLevel"
  | "personalRating"
  | "hallOfFame"
  | "favorite";

export type MergeSide = "keep" | "drop";
export type MergeChoices = Partial<Record<MergeField, MergeSide>>;

export interface MergeConflict {
  field: MergeField;
  label: string;
  /** 選択肢の表示。写真は画像で見せるため、ここでは使わない。 */
  keep: string;
  drop: string;
}

export interface MergePlan {
  conflicts: MergeConflict[];
  /** 残す店に足される URL。 */
  newUrls: string[];
  /** まとめたあとのメモ。 */
  memo?: string;
  /** 選ばなくてよい値。残す店が空なら、もう一方の値で補う。 */
  filled: Partial<Restaurant>;
}

const BUSINESS_LABELS: Record<BusinessStatus, string> = { closed: "閉業", suspended: "休業中" };
const yesNo = (value: unknown) => (value ? "オン" : "オフ");

const FIELDS: {
  field: MergeField;
  label: string;
  show: (value: never) => string;
  /** 未入力とみなす値は競合にせず、もう一方で補う。 */
  blank?: (value: never) => boolean;
}[] = [
  { field: "name", label: "店名", show: String },
  { field: "thumbnailUrl", label: "表紙の写真", show: () => "", blank: isMissing },
  { field: "nickname", label: "愛称", show: String, blank: isMissing },
  { field: "emoji", label: "絵文字", show: String, blank: isMissing },
  { field: "address", label: "住所", show: String, blank: isMissing },
  { field: "nearestStation", label: "最寄り駅", show: String, blank: isMissing },
  { field: "phone", label: "電話番号", show: String, blank: isMissing },
  {
    field: "priceRange",
    label: "予算",
    show: (value: string) => priceRangeLabel(value) ?? value,
    blank: isMissing,
  },
  {
    field: "businessStatus",
    label: "営業状況",
    show: (value: BusinessStatus | undefined) => (value ? BUSINESS_LABELS[value] : "指定なし"),
  },
  {
    field: "archived",
    label: "アーカイブ",
    show: (value: boolean) => (value ? "アーカイブ中" : "通常の表示"),
  },
  { field: "desireLevel", label: "行きたい度", show: String },
  {
    field: "personalRating",
    label: "個人的評価",
    show: String,
    blank: (value: number) => value === 0,
  },
  { field: "hallOfFame", label: "殿堂入り", show: yesNo },
  { field: "favorite", label: "お気に入り", show: yesNo },
];

function isMissing(value: string | undefined): boolean {
  return !value?.trim();
}

export function planMerge(keep: Restaurant, drop: Restaurant): MergePlan {
  const conflicts: MergeConflict[] = [];
  const filled: Partial<Restaurant> = {};
  for (const { field, label, show, blank } of FIELDS) {
    const [a, b] = [keep[field], drop[field]];
    if (a === b) continue;
    if (blank?.(b as never)) continue;
    if (blank?.(a as never)) {
      Object.assign(filled, { [field]: b });
      continue;
    }
    conflicts.push({ field, label, keep: show(a as never), drop: show(b as never) });
  }

  const known = new Set(urlsOf(keep).map(urlKey));
  const newUrls = urlsOf(drop).filter((url) => {
    if (known.has(urlKey(url))) return false;
    known.add(urlKey(url));
    return true;
  });

  const [a, b] = [keep.memo?.trim() ?? "", drop.memo?.trim() ?? ""];
  const memo = !b || a.includes(b) ? a : !a || b.includes(a) ? b : `${a}\n---\n${b}`;
  return { conflicts, newUrls, memo: memo || undefined, filled };
}

/** 選択を反映した、残す店への更新内容。競合の選択がなければ残す店の値のまま。 */
export function mergePatch(
  keep: Restaurant,
  drop: Restaurant,
  plan: MergePlan,
  choices: MergeChoices,
): Partial<Restaurant> {
  const patch: Partial<Restaurant> = { ...plan.filled };
  for (const { field } of plan.conflicts) {
    if (choices[field] === "drop") Object.assign(patch, { [field]: drop[field] });
  }
  const urls = [...urlsOf(keep), ...plan.newUrls];
  if (plan.newUrls.length > 0) {
    const [sourceUrl, ...extraUrls] = urls;
    Object.assign(patch, { sourceUrl, extraUrls });
  }
  if (drop.urlLabels) {
    patch.urlLabels = pruneUrlLabels(urls, { ...drop.urlLabels, ...labelsByUrl(urls, keep) });
  }
  // 写真は両方の店の分が残る。選ぶのは表紙だけ。
  delete patch.thumbnailUrl;
  if (choices.thumbnailUrl === "drop") {
    patch.photos = coverFirst(mergePhotos(photosOf(keep), photosOf(drop)), drop.thumbnailUrl);
  }
  if (plan.memo !== keep.memo) patch.memo = plan.memo;
  return patch;
}

function photosOf(restaurant: Restaurant): RestaurantPhoto[] {
  return (
    restaurant.photos ?? (restaurant.thumbnailUrl ? [toPhoto(restaurant.thumbnailUrl)] : [])
  );
}

/** 残す店の名前を、いまのURLの書き方で引き直す。 */
function labelsByUrl(urls: string[], restaurant: Restaurant): UrlLabels {
  return pruneUrlLabels(urls, restaurant.urlLabels) ?? {};
}

function urlsOf(restaurant: Restaurant): string[] {
  return [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])].filter(
    (url): url is string => !!url,
  );
}

function urlKey(url: string): string {
  return tryNormalizeUrl(url) ?? url;
}
