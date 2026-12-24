/**
 * ゴミ箱の設定 (docs/specs/follow-up/data-protection.md SAFE01)。
 * 保持日数は仮の値。期限を過ぎた店・記録の自動消去は、最終値と告知方法が決まるまで動かさない。
 */
export const TRASH_RETENTION_DAYS = 30;
export const TRASH_AUTO_PURGE_ENABLED = false;
