import type { RatingRangeCriteria } from "@/domain/models";

/**
 * 評価レンジ条件(行きたい度/お気に入り度/個人的評価の下限・上限)の共通処理。
 * 決定モードの候補条件(CandidateFilter)と探すタブの検索条件(RestaurantSearchCriteria)で共有する。
 * 値は0..5で両端を含む。未指定の側は制限なし。
 */

/** 正準化・表示で使う順序。criteriaKeyはキーの挿入順に依存するため変えないこと。 */
const RATING_RANGE_ENTRIES = [
  { label: "行きたい度", minKey: "desireLevelMin", maxKey: "desireLevelMax" },
  { label: "お気に入り度", minKey: "favoriteLevelMin", maxKey: "favoriteLevelMax" },
  { label: "個人的評価", minKey: "personalRatingMin", maxKey: "personalRatingMax" },
] as const;

/** 指定のある評価レンジだけをtargetへ写す(正準化用)。 */
export function copyRatingRanges(source: RatingRangeCriteria, target: RatingRangeCriteria): void {
  for (const { minKey, maxKey } of RATING_RANGE_ENTRIES) {
    if (source[minKey] !== undefined) target[minKey] = source[minKey];
    if (source[maxKey] !== undefined) target[maxKey] = source[maxKey];
  }
}

/** 表示ラベル用に「行きたい度3〜5」のような断片を追加する。 */
export function describeRatingRanges(criteria: RatingRangeCriteria, parts: string[]): void {
  for (const { label, minKey, maxKey } of RATING_RANGE_ENTRIES) {
    const min = criteria[minKey];
    const max = criteria[maxKey];
    if (min === undefined && max === undefined) {
      continue;
    }
    parts.push(`${label}${min ?? 0}〜${max ?? 5}`);
  }
}
