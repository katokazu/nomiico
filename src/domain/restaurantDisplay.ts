import type { Restaurant } from "./models";

/** 一覧と詳細での店の見せ方 (docs/specs/follow-up/registration-and-search.md QUICK01・QUICK03・QUICK05)。 */

/** 本人の画面の一覧で使う名前。共有・地図・手渡しには使わず、正式名(name)を使うこと。 */
export function displayName(restaurant: Pick<Restaurant, "name" | "nickname">): string {
  return restaurant.nickname || restaurant.name;
}

/** この回数から常連とみなす。仮の値で、表示だけに使う。 */
export const REGULAR_VISITS = 10;

/** 訪問回数の表示。0回なら出さない。訪問済みの印だけでは増えない。 */
export function visitCountLabel(count: number): string | undefined {
  if (count <= 0) return undefined;
  if (count === 1) return "初訪問";
  if (count === 3 || count === REGULAR_VISITS) return `${count}回目`;
  return count > REGULAR_VISITS ? `常連・${count}回` : `${count}回`;
}
