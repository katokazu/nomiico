/**
 * アプリロックの設定 (docs/specs/follow-up/pins-and-personalization.md PLUS03)。
 * アプリを離れてから、認証なしで戻れる時間。仮の値で、0 は戻るたびに認証を求める。
 * 地図や写真選択から戻るたびの負担は実機で確かめて決め直す。
 */
export const APP_LOCK_GRACE_MS = 0;
