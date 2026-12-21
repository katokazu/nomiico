/**
 * リサーフェシング通知の調整値 (docs/specs/resurfacing.md)。
 * ロジック本体には直書きせずここに分離する (docs/standards/coding.md #品質ゲート)。
 */

/** user_settings.notify_times が未設定のときの通知時刻(食事前)。 */
export const DEFAULT_NOTIFY_TIMES = ["11:00", "17:00"] as const;

/** 設定画面で選べる通知時刻の候補。 */
export const NOTIFY_TIME_OPTIONS = ["11:00", "12:00", "17:00", "18:00", "20:00"] as const;

/** 設定画面で選べる1日あたりの通知上限。 */
export const NOTIFY_MAX_PER_DAY_OPTIONS = [1, 2] as const;

/**
 * 先行スケジュールする日数の範囲。OSの保留枠(iOSは64件)に余裕を持たせ、
 * アプリ起動・フォアグラウンド復帰のたびに入れ替える前提で短めに取る。
 */
export const SCHEDULE_HORIZON_DAYS = 7;

/** 先行スケジュールする通知の最大件数(直近N件)。 */
export const MAX_PENDING_REMINDERS = 10;

/** 同じ店を再び通知するまで空ける日数。短期間の重複提案を防ぐ。 */
export const RESURFACE_SUPPRESS_DAYS = 30;

/** この日数を超えて未訪問なら「まだ行きたい？」確認として通知する。 */
export const STILL_WANT_AFTER_DAYS = 180;

/** 候補選定でDBから読む候補プールの上限(スコア前の事前絞り込み)。 */
export const RESURFACING_CANDIDATE_POOL = 500;
