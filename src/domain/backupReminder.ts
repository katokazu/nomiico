import type { BackupReminderSetting, ExportRecord } from "./models";

/** バックアップの案内の判定 (docs/specs/follow-up/data-protection.md SAFE04)。時刻は引数で受け取る。 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface BackupReminderInput {
  setting: BackupReminderSetting | undefined;
  exports: (ExportRecord | undefined)[];
  /** いちばん古い登録の日時。店が無ければ案内しない。 */
  firstCreatedAt?: string;
  /** 前回の書き出し(無ければ最初)より後に登録した店の数。 */
  createdSince: number;
  now: Date;
  days: number;
  newRestaurants: number;
}

export interface BackupReminderPlan {
  /** 案内する日時。過去なら、いま案内してよい。 */
  dueAt: Date;
  message: string;
}

export function lastExportOf(exports: (ExportRecord | undefined)[]): ExportRecord | undefined {
  return exports
    .filter((record): record is ExportRecord => !!record)
    .sort((a, b) => a.generatedAt.localeCompare(b.generatedAt))
    .at(-1);
}

export function planBackupReminder(input: BackupReminderInput): BackupReminderPlan | null {
  const { setting, now } = input;
  if (!setting?.enabled || !input.firstCreatedAt) return null;
  const last = lastExportOf(input.exports);
  const base = Date.parse(last?.generatedAt ?? input.firstCreatedAt);
  if (Number.isNaN(base)) return null;
  const many = input.createdSince >= input.newRestaurants;
  let due = many ? Math.min(base + input.days * DAY_MS, now.getTime()) : base + input.days * DAY_MS;
  if (setting.snoozedUntil) due = Math.max(due, Date.parse(setting.snoozedUntil) || 0);
  return {
    dueAt: new Date(due),
    message: last
      ? // 外部に保存できたかはアプリから分からない。確認できていないことも伝える。
        `${many ? `前回の書き出しのあと、お店が${input.createdSince}件増えました。` : "前回の書き出しから日がたちました。"}保存先に前回のファイルがあるかも確認しましょう`
      : "まだ一度も書き出していません。機種変更や故障に備えて残しておきましょう",
  };
}

/** 案内する日時以降で、最初に来る通知の時間帯。 */
export function nextNotifyTime(from: Date, times: readonly string[]): Date | null {
  const slots: number[] = [];
  for (let day = 0; day <= 1; day += 1) {
    for (const time of times) {
      const [hour, minute] = time.split(":").map(Number);
      const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + day, hour, minute);
      if (at.getTime() > from.getTime()) slots.push(at.getTime());
    }
  }
  return slots.length > 0 ? new Date(Math.min(...slots)) : null;
}
