import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import type { QueryClient } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";
import {
  ACTION_BACKUP_LATER,
  ACTION_BACKUP_STOP,
  scheduleBackupReminder,
  setBackupReminderEnabled,
  snoozeBackupReminder,
} from "@/services/backupReminder";
import { handleReminderResponse, scheduleReminders } from "@/services/resurfacing";
import { useNotificationPromptStore } from "@/state/notificationPromptStore";

import { configureNotifications, expoNotifier } from "./expoNotifier";

/**
 * アプリ側のリサーフェシング配線 (docs/specs/resurfacing.md)。
 * 再スケジュール・通知タップの遷移・初回保存後の許可シートの起点をまとめる。
 */

let rescheduling: Promise<void> | null = null;

/** 現在の設定で通知を入れ替える。重なって呼ばれても1回にまとめ、失敗してもアプリ動作は止めない。 */
export function rescheduleReminders(): Promise<void> {
  rescheduling ??= runReschedule().finally(() => {
    rescheduling = null;
  });
  return rescheduling;
}

function runReschedule(): Promise<void> {
  return scheduleReminders({
    restaurants: localSqliteRepository.restaurants,
    settings: localSqliteRepository.settings,
    notifier: expoNotifier,
  })
    // 上の入れ替えは予約をすべて取り消すので、バックアップの案内はそのあとに足す。
    .then(() => scheduleBackupReminder(localSqliteRepository, expoNotifier))
    .then(() => undefined)
    .catch((error: unknown) => {
      console.warn("[resurfacing] reschedule failed", error);
    });
}

/**
 * 店を保存できた直後に呼ぶ。まだ一度も尋ねていなければ文脈付きシートを開く
 * (初回起動ではいきなり求めない)。OS側で既に許可済みならシートは出さずに記録だけ合わせる。
 */
export async function promptNotificationPermissionAfterSave(): Promise<void> {
  try {
    const settings = await localSqliteRepository.settings.getSettings();
    if (settings.notifPermissionStatus !== "unasked") {
      return;
    }
    const permission = await expoNotifier.getPermission();
    if (permission === "granted") {
      await localSqliteRepository.settings.setNotifPermission("granted");
      await rescheduleReminders();
      return;
    }
    if (permission === "denied") {
      // OSで拒否済みならシートで尋ねても許可ダイアログは出ないため、設定画面の案内に任せる。
      await localSqliteRepository.settings.setNotifPermission("denied");
      return;
    }
    useNotificationPromptStore.getState().open();
  } catch (error) {
    console.warn("[resurfacing] permission prompt failed", error);
  }
}

/** シートの「通知をオンにする」。OS許可を求め、結果を記録して予約し直す。 */
export async function enableNotificationsFromPrompt(): Promise<boolean> {
  const permission = await expoNotifier.requestPermission();
  const granted = permission === "granted";
  await localSqliteRepository.settings.setNotifPermission(granted ? "granted" : "denied");
  if (granted) {
    await localSqliteRepository.settings.updateSettings({ notificationsEnabled: true });
  }
  await rescheduleReminders();
  return granted;
}

/**
 * ルートで1度だけ使うフック。interactive は画面を操作できる(ロック中でない)とき、background は
 * 最初の画面が出たあとに true にする(PERF01)。起動時・フォアグラウンド復帰時に再スケジュールし、
 * 通知タップ(コールドスタート含む)で該当店の詳細へ遷移する。
 */
export function useResurfacingRuntime(
  { interactive, background }: { interactive: boolean; background: boolean },
  queryClient: QueryClient,
): void {
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!background) {
      return;
    }
    void configureNotifications()
      .catch(() => undefined)
      .then(rescheduleReminders);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void rescheduleReminders();
      }
    });
    return () => subscription.remove();
  }, [background]);

  useEffect(() => {
    if (!interactive || !lastResponse) {
      return;
    }
    const key = `${lastResponse.notification.request.identifier}:${lastResponse.actionIdentifier}`;
    if (handledRef.current === key) {
      return;
    }
    handledRef.current = key;
    if (lastResponse.notification.request.content.data?.kind === "backup") {
      Notifications.clearLastNotificationResponse();
      void handleBackupResponse(lastResponse.actionIdentifier, queryClient);
      return;
    }
    void handleReminderResponse(
      localSqliteRepository.restaurants,
      lastResponse.notification.request.content.data,
      lastResponse.actionIdentifier,
    )
      .then((result) => {
        Notifications.clearLastNotificationResponse();
        if (result.kind === "ignored") {
          return;
        }
        void queryClient.invalidateQueries({ queryKey: ["restaurants"] });
        if (result.kind === "open") {
          // 一覧を経由せず、その店の詳細(下部の「ここにする」から決定)へ直接入る。
          router.push({ pathname: "/restaurant/[id]", params: { id: result.restaurantId } });
        }
        void rescheduleReminders();
      })
      .catch((error: unknown) => {
        console.warn("[resurfacing] notification response failed", error);
      });
  }, [interactive, lastResponse, queryClient]);
}

async function handleBackupResponse(action: string, queryClient: QueryClient): Promise<void> {
  try {
    if (action === ACTION_BACKUP_LATER) await snoozeBackupReminder(localSqliteRepository);
    else if (action === ACTION_BACKUP_STOP) {
      await setBackupReminderEnabled(localSqliteRepository, false);
    } else router.push("/data-io");
    await rescheduleReminders();
    await queryClient.invalidateQueries({ queryKey: ["preferences"] });
    await queryClient.invalidateQueries({ queryKey: ["backupReminder"] });
  } catch (error) {
    console.warn("[backup] reminder response failed", error);
  }
}
