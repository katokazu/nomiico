import type { Restaurant } from "./models";
import { priceRangeLabel } from "./priceRange";

/**
 * 手渡し中に見せる情報 (docs/specs/follow-up/pins-and-personalization.md PLUS04 #手渡し中の表示)。
 * 正式な店名・ジャンル・エリア・予算はいつも見せる。ここに挙げた項目は、本人が許可したときだけ見せる。
 * 愛称・タグ・ピン・出典・同行者・住所は許可の対象にもしない。
 */
export const HANDOFF_FIELDS = [
  "photo",
  "desireLevel",
  "personalRating",
  "marks",
  "visits",
  "memo",
] as const;
export type HandoffField = (typeof HANDOFF_FIELDS)[number];

export const HANDOFF_FIELD_LABELS: Record<HandoffField, string> = {
  photo: "お店の写真（スクショを含みます）",
  desireLevel: "行きたい度",
  personalRating: "個人的評価",
  marks: "殿堂入り・お気に入り",
  visits: "訪問した回数と最終訪問日",
  memo: "お店のメモ",
};

export interface HandoffSettings {
  enabled: boolean;
  show: HandoffField[];
}

/** 初めて使うときは守る側に倒し、追加の項目は何も見せない。 */
export const DEFAULT_HANDOFF: HandoffSettings = { enabled: true, show: [] };

/** 手渡し中の画面に渡してよい形。隠す項目は値そのものを持たせない。 */
export type HandoffRestaurant = Pick<Restaurant, "id" | "name" | "genres" | "areas"> &
  Partial<
    Pick<
      Restaurant,
      | "thumbnailUrl"
      | "photos"
      | "desireLevel"
      | "personalRating"
      | "hallOfFame"
      | "favorite"
      | "visitCount"
      | "lastVisitedAt"
      | "memo"
    >
  > & { budget?: string };

export function maskForHandoff(
  restaurant: Restaurant,
  show: readonly HandoffField[],
): HandoffRestaurant {
  const { id, name, genres, areas } = restaurant;
  return {
    id,
    name,
    genres,
    areas,
    budget: priceRangeLabel(restaurant.priceRange),
    ...(show.includes("photo") && {
      thumbnailUrl: restaurant.thumbnailUrl,
      photos: restaurant.photos,
    }),
    ...(show.includes("desireLevel") && { desireLevel: restaurant.desireLevel }),
    ...(show.includes("personalRating") && { personalRating: restaurant.personalRating }),
    ...(show.includes("marks") && {
      hallOfFame: restaurant.hallOfFame,
      favorite: restaurant.favorite,
    }),
    ...(show.includes("visits") && {
      visitCount: restaurant.visitCount,
      lastVisitedAt: restaurant.lastVisitedAt,
    }),
    ...(show.includes("memo") && { memo: restaurant.memo }),
  };
}
