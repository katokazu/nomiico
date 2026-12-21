/**
 * 予算(price_range)の固定選択肢。
 *
 * DBのprice_rangeはTEXTのまま、上限金額の数値文字列を正準値として保存する。
 * 決定モードの予算フィルタはCAST(price_range AS INTEGER) <= budgetMaxで比較するため
 * (src/data/sqlite/restaurantRepository.ts #pickCandidates)、値は数値で始まる必要がある。
 * 「2万円以上」は上限なしの意味なので、どの予算フィルタにも一致しない番兵値を使う。
 */

export const PRICE_UNLIMITED_VALUE = "99999";

export const PRICE_RANGE_OPTIONS: { value: string; label: string }[] = [
  { value: "2000", label: "〜2,000円" },
  { value: "3000", label: "〜3,000円" },
  { value: "5000", label: "〜5,000円" },
  { value: "8000", label: "〜8,000円" },
  { value: "10000", label: "〜10,000円" },
  { value: "20000", label: "〜20,000円" },
  { value: PRICE_UNLIMITED_VALUE, label: "2万円以上" },
];

/** 決定モードの予算フィルタ(budgetMax)の選択肢。「2万円以上」は上限として意味を持たないため除く。 */
export const BUDGET_FILTER_OPTIONS = PRICE_RANGE_OPTIONS.filter(
  (option) => option.value !== PRICE_UNLIMITED_VALUE,
).map((option) => ({ max: Number(option.value), label: option.label }));

/** 表示用ラベル。正準値以外(取り込んだ自由文字列)はそのまま返す。 */
export function priceRangeLabel(priceRange: string | undefined): string | undefined {
  if (!priceRange) {
    return undefined;
  }
  return PRICE_RANGE_OPTIONS.find((option) => option.value === priceRange)?.label ?? priceRange;
}
