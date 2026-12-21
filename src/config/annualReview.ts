/**
 * 年間振り返りの調整値 (docs/specs/annual-review.md)。
 * 画面・集計に直書きせずここへ分離する (docs/standards/coding.md #品質ゲート)。
 */

/** 保存から初訪問までこの日数以上空いたら「眠っていたのに行けた」とみなす。 */
export const DORMANT_DAYS = 90;

/** 「眠っていたのに行けたお店」に並べる件数。 */
export const DORMANT_VISITED_LIMIT = 3;

/** 「よく行ったジャンル・エリア」の上位件数。 */
export const ANNUAL_TOP_LABELS_LIMIT = 3;

/** 「写真で振り返る」に並べる枚数。 */
export const ANNUAL_PHOTO_LIMIT = 9;
