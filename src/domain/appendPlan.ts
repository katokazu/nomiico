import type { DraftLabel, Restaurant } from "./models";
import type { RestaurantFormValues } from "./restaurantForm";
import { tryNormalizeUrl, uniqueUrls } from "./urlNormalize";

/**
 * 下書き・入力途中の内容を既存の店へ足すときの差分 (docs/specs/drafts.md D7)。
 * 既存の値は上書きせず、足せるものと送らないものを分けて本人に見せる。
 */
export interface AppendPlan {
  newUrls: string[];
  memo?: string; // 足したあとのメモ全文。変わらなければ undefined
  addedMemo?: string; // 末尾に足す部分
  address?: string; // 既存が空のときだけ補う
  phone?: string;
  image: "none" | "add" | "conflict";
  imageUri?: string;
  genreIds: string[]; // 新しく足す分だけ
  areaIds: string[];
  tagIds: string[];
  /** 既存の店には送らない入力。残すか捨てるかを本人に確認する。 */
  unsent: string[];
}

export function planAppend(target: Restaurant, source: RestaurantFormValues): AppendPlan {
  const known = new Set(
    [target.sourceUrl, ...(target.extraUrls ?? [])]
      .filter((url): url is string => !!url)
      .map((url) => tryNormalizeUrl(url) ?? url),
  );
  const newUrls = uniqueUrls(source.urls.map((url) => url.trim()).filter(Boolean)).filter(
    (url) => !known.has(tryNormalizeUrl(url) ?? url),
  );

  const memo = source.memo.trim();
  const currentMemo = target.memo?.trim() ?? "";
  const addedMemo = memo && !currentMemo.includes(memo) ? memo : undefined;

  const added = (ids: string[], current: DraftLabel[]) =>
    ids.filter((id) => !current.some((label) => label.id === id));

  const unsent: string[] = [];
  const differs = (value: string, current: string | undefined) =>
    value.trim().length > 0 && value.trim() !== (current ?? "").trim();
  if (differs(source.name, target.name)) unsent.push(`店名「${source.name.trim()}」`);
  if (target.address && differs(source.address, target.address)) {
    unsent.push(`住所「${source.address.trim()}」`);
  }
  if (target.phone && differs(source.phone, target.phone)) {
    unsent.push(`電話番号「${source.phone.trim()}」`);
  }
  if (source.priceRange && source.priceRange !== target.priceRange) unsent.push("予算");
  if (source.personalRating > 0 && source.personalRating !== target.personalRating) {
    unsent.push("個人的評価");
  }
  if (source.hallOfFame && !target.hallOfFame) unsent.push("殿堂入り");
  if (source.favorite && !target.favorite) unsent.push("お気に入り");
  if (source.visited && !target.visited) unsent.push("訪問済み");

  return {
    newUrls,
    memo: addedMemo ? [currentMemo, addedMemo].filter(Boolean).join("\n---\n") : undefined,
    addedMemo,
    address: target.address ? undefined : source.address.trim() || undefined,
    phone: target.phone ? undefined : source.phone.trim() || undefined,
    image: !source.imageUri || source.imageUri === target.thumbnailUrl
      ? "none"
      : target.thumbnailUrl
        ? "conflict"
        : "add",
    imageUri: source.imageUri,
    genreIds: added(source.genreIds, target.genres),
    areaIds: added(source.areaIds, target.areas),
    tagIds: added(source.tagIds, target.tags),
    unsent,
  };
}

/** 足すものが何もないか(写真の選択は別に確認する)。 */
export function isEmptyAppend(plan: AppendPlan): boolean {
  return (
    plan.newUrls.length === 0 &&
    !plan.memo &&
    !plan.address &&
    !plan.phone &&
    plan.image === "none" &&
    plan.genreIds.length + plan.areaIds.length + plan.tagIds.length === 0
  );
}
