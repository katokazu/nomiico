/**
 * バックアップの設定 (docs/specs/follow-up/data-protection.md SAFE02〜04)。
 * どれも仮の値で、実機での計測と使われ方を見て決め直す。
 */

/** 書き出し・復元のあとにも残しておく空き容量。DBの追記と他のアプリの動作のための余裕。 */
export const FREE_SPACE_MARGIN_BYTES = 50 * 1024 * 1024;

/** 推奨通知の目安。前回の書き出しからの日数か、そのあとに増えた店の数。 */
export const BACKUP_REMINDER_DAYS = 30;
export const BACKUP_REMINDER_NEW_RESTAURANTS = 20;
/** 「後で」を選んだあと、案内しない日数。 */
export const BACKUP_REMINDER_SNOOZE_DAYS = 7;
