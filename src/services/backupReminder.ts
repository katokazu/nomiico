import {
  BACKUP_REMINDER_DAYS,
  BACKUP_REMINDER_NEW_RESTAURANTS,
  BACKUP_REMINDER_SNOOZE_DAYS,
} from "@/config/backup";
import type { LocalSqliteRepository } from "@/data/sqlite/localRepository";
import {
  lastExportOf,
  nextNotifyTime,
  planBackupReminder,
  type BackupReminderPlan,
} from "@/domain/backupReminder";
import { normalizeNotifyTimes } from "@/domain/resurfacingPlan";

import type { NotificationPermissionState } from "./resurfacing";

/**
 * バックアップの案内 (docs/specs/follow-up/data-protection.md SAFE04)。既定はオフ。
 * 書き出しは始めず、書き出しの画面を開くところまでにする。
 */
export const BACKUP_CATEGORY = "backup-reminder";
export const ACTION_BACKUP_NOW = "backup-now";
export const ACTION_BACKUP_LATER = "backup-later";
export const ACTION_BACKUP_STOP = "backup-stop";

type ReminderRepository = Pick<LocalSqliteRepository, "restaurants" | "settings">;

export interface BackupNotifier {
  getPermission(): Promise<NotificationPermissionState>;
  scheduleBackup(fireAt: Date, title: string, body: string): Promise<void>;
}

const later = (from: Date) => {
  const until = new Date(from);
  until.setDate(until.getDate() + BACKUP_REMINDER_SNOOZE_DAYS);
  return until.toISOString();
};

/** いまの案内の予定。届いたまま放置された通知は「後で」と同じに扱い、毎日は繰り返さない。 */
export async function loadBackupReminder(
  repository: ReminderRepository,
  now: Date = new Date(),
): Promise<BackupReminderPlan | null> {
  const preferences = await repository.settings.getPreferences();
  const setting = preferences.backupReminder;
  if (!setting?.enabled) return null;
  const exports = [preferences.csvExport, preferences.fullExport];
  const stats = await repository.restaurants.getRegistrationStats(
    lastExportOf(exports)?.generatedAt,
  );
  return planBackupReminder({
    setting,
    exports,
    ...stats,
    now,
    days: BACKUP_REMINDER_DAYS,
    newRestaurants: BACKUP_REMINDER_NEW_RESTAURANTS,
  });
}

/** 通知を予約する。ほかの予約をすべて取り消したあとに呼ぶ(services/notifications/runtime.ts)。 */
export async function scheduleBackupReminder(
  repository: ReminderRepository,
  notifier: BackupNotifier,
  now: Date = new Date(),
): Promise<Date | null> {
  const { settings } = repository;
  const setting = (await settings.getPreferences()).backupReminder;
  if (!setting?.enabled) return null;
  if (setting.scheduledFor && setting.scheduledFor <= now.toISOString()) {
    await settings.setPreference("backupReminder", {
      enabled: true,
      snoozedUntil: later(new Date(setting.scheduledFor)),
    });
  }
  const plan = await loadBackupReminder(repository, now);
  if (!plan || (await notifier.getPermission()) !== "granted") return null;
  const times = normalizeNotifyTimes((await settings.getSettings()).notifyTimes);
  const fireAt = nextNotifyTime(plan.dueAt > now ? plan.dueAt : now, times);
  if (!fireAt) return null;
  await notifier.scheduleBackup(fireAt, "バックアップしませんか？", plan.message);
  const current = (await settings.getPreferences()).backupReminder;
  if (current?.enabled) {
    await settings.setPreference("backupReminder", {
      ...current,
      scheduledFor: fireAt.toISOString(),
    });
  }
  return fireAt;
}

export async function snoozeBackupReminder(
  repository: ReminderRepository,
  now: Date = new Date(),
): Promise<void> {
  await repository.settings.setPreference("backupReminder", {
    enabled: true,
    snoozedUntil: later(now),
  });
}

export async function setBackupReminderEnabled(
  repository: ReminderRepository,
  enabled: boolean,
): Promise<void> {
  await repository.settings.setPreference("backupReminder", { enabled });
}
