/**
 * 振り返り・統計ダッシュボードの表示件数 (docs/specs/stats-dashboard.md)。
 * 画面・Repositoryに直書きせずここへ分離する (docs/standards/coding.md #品質ゲート)。
 */

/** 「眠っている行きたい」に出す未訪問店舗の件数。多すぎると一覧化して決定から遠のく。 */
export const DORMANT_WANTS_LIMIT = 5;

/** 「訪問の推移」で並べる月バケットの数(直近Nか月)。 */
export const VISIT_TREND_MONTHS = 12;

/** 「よく行く傾向」のジャンル/エリア上位件数。 */
export const TOP_LABELS_LIMIT = 5;

/** 「思い出ハイライト」に出す写真の上限。超過分は既存の訪問一覧へ委ねる。 */
export const MEMORY_HIGHLIGHT_LIMIT = 30;
