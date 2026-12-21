import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { PlannedReminder } from "@/domain/resurfacingPlan";
import {
  ACTION_ARCHIVE,
  ACTION_WANT,
  STILL_WANT_CATEGORY,
  type NotificationPermissionState,
  type Notifier,
  type ReminderData,
} from "@/services/resurfacing";

/**
 * expo-notifications を使う Notifier 実装 (docs/specs/resurfacing.md)。
 * ネイティブモジュールに依存するため、Jestで読み込まれない別ファイルに分離する。
 */

const ANDROID_CHANNEL_ID = "resurfacing";

let configured = false;

/** 通知ハンドラ・Androidチャンネル・アクションカテゴリを一度だけ設定する。 */
export async function configureNotifications(): Promise<void> {
  if (configured) {
    return;
  }
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
      name: "保存したお店のリマインド",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  // 「まだ行きたい？」通知のアクションボタン。どちらもアプリ内のJSで処理するため前面に開く。
  await Notifications.setNotificationCategoryAsync(STILL_WANT_CATEGORY, [
    { identifier: ACTION_WANT, buttonTitle: "行きたい", options: { opensAppToForeground: true } },
    {
      identifier: ACTION_ARCHIVE,
      buttonTitle: "アーカイブ",
      options: { opensAppToForeground: true, isDestructive: true },
    },
  ]);
}

function toState(status: Notifications.NotificationPermissionsStatus): NotificationPermissionState {
  if (status.granted) {
    return "granted";
  }
  // iOSの仮許可(provisional)も通知は届くため許可扱いにする。
  if (status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) {
    return "granted";
  }
  return status.canAskAgain ? "undetermined" : "denied";
}

export const expoNotifier: Notifier = {
  async getPermission() {
    return toState(await Notifications.getPermissionsAsync());
  },
  async requestPermission() {
    await configureNotifications();
    return toState(await Notifications.requestPermissionsAsync());
  },
  async cancelAllScheduled() {
    await Notifications.cancelAllScheduledNotificationsAsync();
  },
  async schedule(reminder: PlannedReminder, data: ReminderData) {
    await configureNotifications();
    return Notifications.scheduleNotificationAsync({
      content: {
        title: reminder.title,
        body: reminder.body,
        data: { ...data },
        categoryIdentifier: reminder.kind === "stillWant" ? STILL_WANT_CATEGORY : undefined,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(reminder.fireAt),
        channelId: ANDROID_CHANNEL_ID,
      },
    });
  },
};
