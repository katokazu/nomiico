import { RESURFACING_CANDIDATE_POOL } from "@/config/resurfacing";
import type { RestaurantRepository, SettingsRepository } from "@/data/repository";
import {
  deliveredReminders,
  planResurfacing,
  type PlannedReminder,
  type ReminderKind,
  type ScheduledReminder,
} from "@/domain/resurfacingPlan";

/**
 * 思い出す/リサーフェシング (docs/specs/resurfacing.md)。
 * 端末ローカルのスケジュール通知(expo-notifications)のみを使う。サーバーPushは無い。
 *
 * 流れ(scheduleReminders):
 * 1. 前回計画のうち発火済みの店へ last_suggested_at を反映(ローカル通知は発火時に処理できないため)
 * 2. 既存の予約通知を取り消す
 * 3. settings(ON/OFF・時間帯・上限・寝かせ日数)とOS許可を確認
 * 4. スコア上位から直近N件を選び(domain/resurfacingPlan.ts)、予約して計画を保存
 * アプリ起動/フォアグラウンド復帰のたびに呼び、計画を入れ替える。
 */

export type NotificationPermissionState = "granted" | "denied" | "undetermined";

/** 「まだ行きたい？」通知のアクションボタン。 */
export const STILL_WANT_CATEGORY = "still-want";
export const ACTION_WANT = "want";
export const ACTION_ARCHIVE = "archive";

/** 通知に載せるデータ。タップ時の遷移とアクション処理に使う。 */
export interface ReminderData {
  restaurantId: string;
  kind: ReminderKind;
}

/** expo-notifications の薄い抽象。テストでは差し替える(services/notifications/expoNotifier.ts)。 */
export interface Notifier {
  getPermission(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<NotificationPermissionState>;
  cancelAllScheduled(): Promise<void>;
  /** fireAt に1回だけ発火する通知を予約し、通知IDを返す。 */
  schedule(reminder: PlannedReminder, data: ReminderData): Promise<string>;
}

export interface ResurfacingDeps {
  restaurants: RestaurantRepository;
  settings: SettingsRepository;
  notifier: Notifier;
  now?: () => Date;
}

/** 発火済み(または通知タップ)の店を「提案済み」として記録する。新しい時刻のときだけ上書き。 */
export async function markSuggested(
  restaurants: RestaurantRepository,
  restaurantId: string,
  at: string,
): Promise<void> {
  const restaurant = await restaurants.findById(restaurantId);
  if (!restaurant) {
    return; // 削除済み
  }
  if (restaurant.lastSuggestedAt && restaurant.lastSuggestedAt >= at) {
    return;
  }
  await restaurants.update(restaurantId, { lastSuggestedAt: at });
}

async function runSchedule(deps: ResurfacingDeps): Promise<ScheduledReminder[]> {
  const now = deps.now?.() ?? new Date();

  const previous = await deps.settings.getResurfacingPlan();
  for (const reminder of deliveredReminders(previous, now)) {
    await markSuggested(deps.restaurants, reminder.restaurantId, reminder.fireAt);
  }

  // アプリが予約する通知はリサーフェシングのみのため、全取り消しで入れ替える。
  await deps.notifier.cancelAllScheduled();

  const settings = await deps.settings.getSettings();
  if (!settings.notificationsEnabled || (await deps.notifier.getPermission()) !== "granted") {
    // 通知未許可でもホームの「今日の一店」で再浮上する(通知に依存しない)。
    await deps.settings.setResurfacingPlan([]);
    return [];
  }

  const candidates = await deps.restaurants.pickCandidates(
    { excludeVisited: true },
    { limit: RESURFACING_CANDIDATE_POOL, orderBy: "decisionPrefilter" },
  );
  const plan = planResurfacing(candidates, settings, now);

  const scheduled: ScheduledReminder[] = [];
  for (const reminder of plan) {
    const notificationId = await deps.notifier.schedule(reminder, {
      restaurantId: reminder.restaurantId,
      kind: reminder.kind,
    });
    scheduled.push({ ...reminder, notificationId });
  }
  await deps.settings.setResurfacingPlan(scheduled);
  return scheduled;
}

let inFlight: Promise<ScheduledReminder[]> | null = null;

/**
 * 通知を再評価して入れ替える。起動とフォアグラウンド復帰が重なっても二重予約しないよう、
 * 実行中なら同じPromiseを返す。
 */
export function scheduleReminders(deps: ResurfacingDeps): Promise<ScheduledReminder[]> {
  if (!inFlight) {
    inFlight = runSchedule(deps).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/** 通知データの型ガード。他由来の通知は無視する。 */
export function parseReminderData(data: unknown): ReminderData | null {
  if (!data || typeof data !== "object") {
    return null;
  }
  const { restaurantId, kind } = data as Record<string, unknown>;
  if (typeof restaurantId !== "string" || (kind !== "dormant" && kind !== "stillWant")) {
    return null;
  }
  return { restaurantId, kind };
}

export type ReminderResponseResult =
  | { kind: "open"; restaurantId: string }
  | { kind: "archived"; restaurantId: string }
  | { kind: "ignored" };

/**
 * 通知タップ/アクションの処理。開いた店は提案済みにし、アーカイブは即実行する。
 * 画面遷移は呼出側(ルートレイアウト)が結果を見て行う。
 */
export async function handleReminderResponse(
  restaurants: RestaurantRepository,
  data: unknown,
  actionIdentifier: string,
  now: Date = new Date(),
): Promise<ReminderResponseResult> {
  const parsed = parseReminderData(data);
  if (!parsed) {
    return { kind: "ignored" };
  }
  const restaurant = await restaurants.findById(parsed.restaurantId);
  if (!restaurant) {
    return { kind: "ignored" };
  }
  if (actionIdentifier === ACTION_ARCHIVE) {
    await restaurants.setArchived(parsed.restaurantId, true);
    return { kind: "archived", restaurantId: parsed.restaurantId };
  }
  // 既定タップ/「行きたい」: desireは据え置き、last_suggested_atだけ更新する。
  await markSuggested(restaurants, parsed.restaurantId, now.toISOString());
  return { kind: "open", restaurantId: parsed.restaurantId };
}
