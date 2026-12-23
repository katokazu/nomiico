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

/** シェア画像の生成をこの時間で打ち切り、やり直しを出す(古い端末の WebView の起動も含めた余裕)。 */
export const SHARE_IMAGE_TIMEOUT_MS = 30_000;

/** 訪問がこの件数未満の年は、短いストーリー(まとめ＋カレンダー)にする。 */
export const WRAPPED_LIGHT_MIN_VISITS = 5;

/**
 * 決めるのにかかった時間として数える 1 セッションの上限。これより長いものは
 * 開いたまま放置された可能性が高いので、合計から外す(上限で丸めて足すことはしない)。
 */
export const WRAPPED_DECIDING_MAX_MS = 2 * 60 * 60 * 1000;

/** 週の連続記録を出す最小の週数。 */
export const WRAPPED_STREAK_MIN_WEEKS = 2;

/**
 * 実績バッジの段階。実データがその値に届いたときだけ、届いた最大の段階を出す。
 * 推測で実績を作らない(docs/specs/annual-review.md #実績バッジ)。
 */
export const WRAPPED_ACHIEVEMENT_TIERS = {
  firstVisits: [5, 10, 30],
  longWaitDays: [180, 365],
  weeklyStreak: [4, 8, 12],
  decidedAndWent: [5, 10, 30],
  regular: [3, 5, 10],
} as const;
