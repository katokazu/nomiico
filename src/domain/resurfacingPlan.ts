import {
  DEFAULT_NOTIFY_TIMES,
  MAX_PENDING_REMINDERS,
  RESURFACE_SUPPRESS_DAYS,
  SCHEDULE_HORIZON_DAYS,
  STILL_WANT_AFTER_DAYS,
} from "@/config/resurfacing";

import type { Restaurant, UserSettings } from "./models";
import { scoreCandidates } from "./scoring";

/**
 * リサーフェシング通知の計画 (docs/specs/resurfacing.md)。
 * I/Oを持たない純関数のみ。expo-notificationsへの登録や永続化は services/resurfacing.ts が行う
 * (docs/patterns/implementation-patterns.md #ドメインロジックの純粋性)。
 */

/** 寝かせ候補の再浮上 / 長期未訪問の「まだ行きたい？」確認。 */
export type ReminderKind = "dormant" | "stillWant";

export interface PlannedReminder {
  restaurantId: string;
  kind: ReminderKind;
  /** 発火予定時刻(UTC ISO8601)。 */
  fireAt: string;
  title: string;
  body: string;
}

/** OSへ登録済みの通知。発火済み判定(last_suggested_at更新)のため永続化する。 */
export interface ScheduledReminder extends PlannedReminder {
  notificationId: string;
}

export type ResurfacingSettings = Pick<
  UserSettings,
  "notificationsEnabled" | "notifyTimes" | "notifyMaxPerDay" | "resurfaceAfterDays"
>;

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(fromIso: string, now: Date): number {
  return Math.max(0, (now.getTime() - new Date(fromIso).getTime()) / DAY_MS);
}

/** "HH:MM" を {hour, minute} に。不正値は null。 */
export function parseNotifyTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return { hour, minute };
}

/** 設定の時間帯を正規化(不正値除去・重複除去・時刻順)。空なら既定値。 */
export function normalizeNotifyTimes(times: string[] | undefined): string[] {
  const valid = (times ?? [])
    .map((time) => ({ time, parsed: parseNotifyTime(time) }))
    .filter((entry): entry is { time: string; parsed: { hour: number; minute: number } } =>
      entry.parsed !== null,
    )
    .sort((a, b) => a.parsed.hour * 60 + a.parsed.minute - (b.parsed.hour * 60 + b.parsed.minute))
    .map((entry) => {
      const { hour, minute } = entry.parsed;
      return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    });
  const unique = [...new Set(valid)];
  return unique.length > 0 ? unique : [...DEFAULT_NOTIFY_TIMES];
}

/**
 * 直近の通知枠(ローカル時刻)を古い順に返す。各日、設定時刻のうち now より後のものを
 * 時刻順に1日上限まで採る(当日の早い枠が過ぎていれば後の枠を使う)。
 */
export function buildNotificationSlots(
  now: Date,
  notifyTimes: string[] | undefined,
  maxPerDay: number,
  horizonDays: number = SCHEDULE_HORIZON_DAYS,
  maxSlots: number = MAX_PENDING_REMINDERS,
): Date[] {
  const perDay = Math.max(0, Math.floor(maxPerDay));
  if (perDay === 0 || maxSlots <= 0) {
    return [];
  }
  const times = normalizeNotifyTimes(notifyTimes).map((time) => parseNotifyTime(time)!);
  const slots: Date[] = [];
  for (let dayOffset = 0; dayOffset < horizonDays; dayOffset += 1) {
    let usedToday = 0;
    for (const { hour, minute } of times) {
      if (usedToday >= perDay) {
        break;
      }
      const slot = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + dayOffset,
        hour,
        minute,
        0,
        0,
      );
      if (slot.getTime() <= now.getTime()) {
        continue;
      }
      slots.push(slot);
      usedToday += 1;
      if (slots.length >= maxSlots) {
        return slots;
      }
    }
  }
  return slots;
}

/**
 * 通知対象の候補をスコア上位から選ぶ。
 * 対象: 未アーカイブ・未訪問・保存から resurfaceAfterDays 日以上経過・
 * 直近 RESURFACE_SUPPRESS_DAYS 日以内に提案していない店。スコア(f_unseen含む)の降順、
 * 同点は保存の古い順で安定させる。
 */
export function selectResurfacingCandidates(
  restaurants: Restaurant[],
  resurfaceAfterDays: number,
  now: Date,
  limit: number,
): Restaurant[] {
  if (limit <= 0) {
    return [];
  }
  const eligible = restaurants.filter(
    (restaurant) =>
      !restaurant.archived &&
      !restaurant.visited &&
      daysBetween(restaurant.createdAt, now) >= resurfaceAfterDays &&
      (!restaurant.lastSuggestedAt ||
        daysBetween(restaurant.lastSuggestedAt, now) >= RESURFACE_SUPPRESS_DAYS),
  );
  return scoreCandidates(eligible, { now })
    .sort(
      (a, b) =>
        b.score - a.score || a.restaurant.createdAt.localeCompare(b.restaurant.createdAt),
    )
    .slice(0, limit)
    .map((scored) => scored.restaurant);
}

/** 通知文。「整理して」ではなく「行こう」のきっかけにする (docs/specs/resurfacing.md)。 */
export function buildReminderContent(
  restaurant: Restaurant,
  fireAt: Date,
): Pick<PlannedReminder, "kind" | "title" | "body"> {
  const days = Math.floor(daysBetween(restaurant.createdAt, fireAt));
  if (days >= STILL_WANT_AFTER_DAYS) {
    return {
      kind: "stillWant",
      title: "この店、まだ行きたい？",
      body: `${days}日前に保存した「${restaurant.name}」、まだ行きたい？`,
    };
  }
  return {
    kind: "dormant",
    title: "保存したお店、覚えてる？",
    body: `${days}日前に保存した「${restaurant.name}」、そろそろ行ってみない？`,
  };
}

/**
 * 通知計画を立てる。OFF・候補ゼロなら空(空振り通知を出さない)。
 * 1枠1店で、同じ店は計画内で重複させない(候補が枠より少なければ枠を余らせる)。
 */
export function planResurfacing(
  restaurants: Restaurant[],
  settings: ResurfacingSettings,
  now: Date,
): PlannedReminder[] {
  if (!settings.notificationsEnabled) {
    return [];
  }
  const slots = buildNotificationSlots(now, settings.notifyTimes, settings.notifyMaxPerDay);
  const picks = selectResurfacingCandidates(
    restaurants,
    settings.resurfaceAfterDays,
    now,
    slots.length,
  );
  return picks.map((restaurant, index) => {
    const fireAt = slots[index];
    return {
      restaurantId: restaurant.id,
      fireAt: fireAt.toISOString(),
      ...buildReminderContent(restaurant, fireAt),
    };
  });
}

/** 前回の計画のうち now までに発火したもの(last_suggested_at の更新対象)。 */
export function deliveredReminders<T extends Pick<PlannedReminder, "fireAt">>(
  plan: T[],
  now: Date,
): T[] {
  return plan.filter((reminder) => new Date(reminder.fireAt).getTime() <= now.getTime());
}
