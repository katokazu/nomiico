import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { BACKUP_REMINDER_DAYS, BACKUP_REMINDER_NEW_RESTAURANTS } from "@/config/backup";
import { NOTIFY_MAX_PER_DAY_OPTIONS, NOTIFY_TIME_OPTIONS } from "@/config/resurfacing";
import { localSqliteRepository } from "@/data/sqlite";
import type { UserSettings } from "@/domain/models";
import { normalizeNotifyTimes } from "@/domain/resurfacingPlan";
import { expoNotifier } from "@/services/notifications/expoNotifier";
import { rescheduleReminders } from "@/services/notifications/runtime";
import { setBackupReminderEnabled } from "@/services/backupReminder";
import { submitFeedback } from "@/services/contact";
import { setAppLockEnabled, useAppLockStore } from "@/services/lock/appLock";
import { isPurchasesAvailable } from "@/services/purchases/revenueCat";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { BackupReminderCard } from "@/ui/BackupReminderCard";
import { Button } from "@/ui/Button";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { useThemeMode } from "@/ui/ThemeContext";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { UnusedImagesRow } from "@/ui/UnusedImagesRow";

/**
 * 設定画面 (docs/specs/home-and-decision-ux.md #設定とその入口)。
 * ホーム右上の歯車から入る。閲覧履歴は独立タブに置く。
 *
 * 通知(ON/OFF・時間帯・1日の上限)はリサーフェシング通知の設定 (docs/specs/resurfacing.md)。
 *
 * TODO(実装): アカウント連携(MVPは将来プレースホルダのみ)。
 */
export default function SettingsScreen() {
  const { mode, setMode } = useThemeMode();
  const [feedback, setFeedback] = useState("");
  const queryClient = useQueryClient();
  const preferences = usePreferences();
  const setPreference = useSetPreference();

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const proMutation = useMutation({
    mutationFn: (next: boolean) =>
      localSqliteRepository.settings.updateSettings({ proEntitlement: next }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;
  // 課金が使えるビルドではストアの購入状態が正。テスト用トグルは課金未設定のビルドだけに出す
  // (docs/adr/0009-billing-and-entitlement.md)。
  const purchasesAvailable = isPurchasesAvailable();

  const feedbackMutation = useMutation({
    mutationFn: () => submitFeedback({ message: feedback }),
    onSuccess: () => {
      setFeedback("");
      Alert.alert("送信しました", "フィードバックありがとうございます。");
    },
    onError: () => {
      Alert.alert("送信できませんでした", "通信状況を確認して、もう一度お試しください。");
    },
  });

  const canSendFeedback = feedback.trim().length > 0 && !feedbackMutation.isPending;

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.section}>表示</Text>
        <View style={styles.row}>
          <Ionicons name="moon-outline" size={20} color={colors.sub} />
          <RowLabel>ダークモード</RowLabel>
          <Switch
            value={mode === "dark"}
            onValueChange={(next) => setMode(next ? "dark" : "light")}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.surface}
          />
        </View>
        <View style={styles.row}>
          <Ionicons name="speedometer-outline" size={20} color={colors.sub} />
          <View style={styles.rowText}>
            <RowLabel>動きを減らす</RowLabel>
            <Text style={styles.rowHint}>抽選やカードの演出を省きます。結果は変わりません</Text>
          </View>
          <Switch
            value={preferences?.reduceMotion ?? false}
            onValueChange={(next) => void setPreference("reduceMotion", next)}
            disabled={!preferences}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={colors.surface}
            accessibilityLabel="動きを減らす"
          />
        </View>
        <Pressable style={styles.row} onPress={() => router.push("/home-settings")}>
          <Ionicons name="home-outline" size={20} color={colors.sub} />
          <RowLabel>ホームのカスタマイズ</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/form-settings")}>
          <Ionicons name="options-outline" size={20} color={colors.sub} />
          <RowLabel>登録画面のカスタマイズ</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/list-display")}>
          <Ionicons name="list-outline" size={20} color={colors.sub} />
          <RowLabel>一覧の表示項目</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Text style={styles.section}>通知</Text>
        {settingsQuery.data && <NotificationSettings settings={settingsQuery.data} />}
        <Text style={styles.section}>データ</Text>
        <Pressable style={styles.row} onPress={() => router.push("/organize" as never)}>
          <Ionicons name="pricetags-outline" size={20} color={colors.sub} />
          <RowLabel>ラベルの整理（ジャンル・エリア・タグ）</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/pins" as never)}>
          <Ionicons name="pin-outline" size={20} color={colors.sub} />
          <RowLabel>ピンの管理</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/lists")}>
          <Ionicons name="albums-outline" size={20} color={colors.sub} />
          <RowLabel>{isPro ? "リストの整理" : "リストの整理（Pro）"}</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/stats" as never)}>
          <Ionicons name="stats-chart-outline" size={20} color={colors.sub} />
          <RowLabel>振り返り（統計）</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/data-io" as never)}>
          <Ionicons name="swap-vertical-outline" size={20} color={colors.sub} />
          <RowLabel>取り込み・書き出し</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Pressable style={styles.row} onPress={() => router.push("/trash")}>
          <Ionicons name="trash-outline" size={20} color={colors.sub} />
          <RowLabel>ゴミ箱</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <UnusedImagesRow />
        <BackupReminderRow />
        <Pressable style={styles.row} onPress={() => router.push("/diagnostics")}>
          <Ionicons name="medkit-outline" size={20} color={colors.sub} />
          <RowLabel>診断</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Text style={styles.section}>プライバシー</Text>
        <AppLockRow />
        <Text style={styles.section}>Pro</Text>
        <Pressable style={styles.row} onPress={() => router.push("/pro" as never)}>
          <Ionicons name="star-outline" size={20} color={colors.sub} />
          <RowLabel>nomiico Pro</RowLabel>
          {isPro && <Text style={styles.rowHint}>利用中</Text>}
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        {!purchasesAvailable && (
          <View style={styles.row}>
            <Ionicons name="star-outline" size={20} color={colors.sub} />
            <RowLabel>Pro（テスト）</RowLabel>
            <Switch
              value={isPro}
              onValueChange={(next) => proMutation.mutate(next)}
              disabled={settingsQuery.isLoading || proMutation.isPending}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>
        )}
        <Pressable style={styles.row} onPress={() => router.push("/support" as never)}>
          <Ionicons name="heart-outline" size={20} color={colors.sub} />
          <RowLabel>開発を応援する</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Text style={styles.section}>アカウント連携</Text>
        <Text style={styles.section}>管理</Text>
        <View style={styles.feedbackBox}>
          <View style={styles.feedbackHeader}>
            <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.sub} />
            <Text style={styles.feedbackTitle}>フィードバック</Text>
          </View>
          <TextInput
            style={styles.feedbackInput}
            value={feedback}
            onChangeText={setFeedback}
            placeholder="気づいたことを短く送る"
            placeholderTextColor={colors.faint}
            multiline
            textAlignVertical="top"
          />
          <Button
            label={feedbackMutation.isPending ? "送信中..." : "送信する"}
            icon="send-outline"
            onPress={() => feedbackMutation.mutate()}
            disabled={!canSendFeedback}
          />
        </View>
        <Pressable style={styles.row} onPress={() => router.push("/contact" as never)}>
          <Ionicons name="mail-outline" size={20} color={colors.sub} />
          <RowLabel>ご意見・ご要望</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
        <Text style={styles.section}>アプリ情報</Text>
        <Pressable style={styles.row} onPress={() => router.push("/app-info" as never)}>
          <Ionicons name="information-circle-outline" size={20} color={colors.sub} />
          <RowLabel>アプリ情報</RowLabel>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingScreen>
  );
}

/** バックアップの案内 (docs/specs/follow-up/data-protection.md SAFE04)。既定はオフ。 */
function BackupReminderRow() {
  const queryClient = useQueryClient();
  const preferences = usePreferences();
  const enabled = preferences?.backupReminder?.enabled ?? false;
  const permissionQuery = useQuery({
    queryKey: ["notifPermission"],
    queryFn: () => expoNotifier.getPermission(),
  });
  const mutation = useMutation({
    mutationFn: async (next: boolean) => {
      if (next && (await expoNotifier.getPermission()) === "undetermined") {
        await expoNotifier.requestPermission();
      }
      await setBackupReminderEnabled(localSqliteRepository, next);
    },
    onError: () => Alert.alert("変更できませんでした", "もう一度お試しください。"),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["preferences"] });
      await queryClient.invalidateQueries({ queryKey: ["backupReminder"] });
      await queryClient.invalidateQueries({ queryKey: ["notifPermission"] });
      await rescheduleReminders();
    },
  });
  return (
    <>
      <View style={styles.row}>
        <Ionicons name="shield-checkmark-outline" size={20} color={colors.sub} />
        <View style={styles.rowText}>
          <RowLabel>バックアップの案内</RowLabel>
          <Text style={styles.rowHint}>
            前回の書き出しから{BACKUP_REMINDER_DAYS}日か、新しいお店が
            {BACKUP_REMINDER_NEW_RESTAURANTS}件増えたらお知らせします
            {enabled && permissionQuery.data !== "granted"
              ? "。端末の通知が許可されていないため、ホームとこの画面だけに出ます"
              : ""}
          </Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(next) => mutation.mutate(next)}
          disabled={!preferences || mutation.isPending}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
          accessibilityLabel="バックアップの案内"
        />
      </View>
      <BackupReminderCard />
    </>
  );
}

/** アプリロック (docs/specs/follow-up/pins-and-personalization.md PLUS03)。 */
function AppLockRow() {
  const enabled = useAppLockStore((state) => state.enabled);
  const busy = useAppLockStore((state) => state.authenticating);
  const change = async (next: boolean) => {
    try {
      const result = await setAppLockEnabled(next);
      if (result === "unavailable") {
        Alert.alert(
          "端末の画面ロックが必要です",
          "端末の設定で、パスコードや指紋・顔などの画面ロックを設定してから有効にしてください。",
        );
      } else if (result === "done") {
        showToast(next ? "アプリロックを有効にしました" : "アプリロックを無効にしました");
      }
    } catch {
      Alert.alert("変更できませんでした", "もう一度お試しください。");
    }
  };
  return (
    <View style={styles.row}>
      <Ionicons name="lock-closed-outline" size={20} color={colors.sub} />
      <View style={styles.rowText}>
        <RowLabel>アプリロック</RowLabel>
        <Text style={styles.rowHint}>
          開くときと戻るときに、端末の指紋・顔・パスコードで確認します。通知とホーム画面のウィジェットに出るお店の名前は隠れません
        </Text>
      </View>
      <Switch
        value={enabled}
        onValueChange={(next) => void change(next)}
        disabled={busy}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.surface}
        accessibilityLabel="アプリロック"
      />
    </View>
  );
}

/** 通知(思い出す)の設定。変更のたびに予約を入れ替える。 */
function NotificationSettings({ settings }: { settings: UserSettings }) {
  const queryClient = useQueryClient();
  const permissionQuery = useQuery({
    queryKey: ["notifPermission"],
    queryFn: () => expoNotifier.getPermission(),
  });

  const updateMutation = useMutation({
    mutationFn: (patch: Partial<UserSettings>) =>
      localSqliteRepository.settings.updateSettings(patch),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      await rescheduleReminders();
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async (next: boolean) => {
      if (!next) {
        await localSqliteRepository.settings.updateSettings({ notificationsEnabled: false });
        return;
      }
      let permission = await expoNotifier.getPermission();
      if (permission === "undetermined") {
        permission = await expoNotifier.requestPermission();
      }
      await localSqliteRepository.settings.setNotifPermission(
        permission === "granted" ? "granted" : "denied",
      );
      await localSqliteRepository.settings.updateSettings({ notificationsEnabled: true });
      if (permission !== "granted") {
        Alert.alert(
          "通知が許可されていません",
          "端末の設定でこのアプリの通知を許可すると、保存したお店を思い出せます。",
          [
            { text: "閉じる", style: "cancel" },
            { text: "設定を開く", onPress: () => void Linking.openSettings() },
          ],
        );
      }
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      await queryClient.invalidateQueries({ queryKey: ["notifPermission"] });
      await rescheduleReminders();
    },
  });

  // OS許可をまだ尋ねていない間は実際には届かないため、オフとして見せる(オンで許可を求める)。
  const enabled = settings.notificationsEnabled && permissionQuery.data !== "undetermined";
  const permissionDenied = enabled && permissionQuery.data === "denied";
  const times = normalizeNotifyTimes(settings.notifyTimes);
  const busy = updateMutation.isPending || toggleMutation.isPending;

  const toggleTime = (time: string) => {
    const next = times.includes(time) ? times.filter((t) => t !== time) : [...times, time];
    if (next.length === 0) {
      return; // 時間帯は最低1つ残す
    }
    updateMutation.mutate({ notifyTimes: normalizeNotifyTimes(next) });
  };

  return (
    <>
      <View style={styles.row}>
        <Ionicons name="notifications-outline" size={20} color={colors.sub} />
        <View style={styles.rowText}>
          <RowLabel>保存したお店を思い出す通知</RowLabel>
          <Text style={styles.rowHint}>寝かせた候補の再浮上・「まだ行きたい？」</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(next) => toggleMutation.mutate(next)}
          disabled={busy}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
        />
      </View>
      {permissionDenied && (
        <Pressable style={styles.notice} onPress={() => void Linking.openSettings()}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.primary} />
          <Text style={styles.noticeText}>
            端末の設定で通知がオフになっています。タップして設定を開く
          </Text>
        </Pressable>
      )}
      {enabled && (
        <View style={styles.optionBox}>
          <Text style={styles.optionLabel}>通知する時間帯</Text>
          <View style={styles.chips}>
            {NOTIFY_TIME_OPTIONS.map((time) => (
              <OptionChip
                key={time}
                label={time}
                selected={times.includes(time)}
                onPress={() => toggleTime(time)}
                disabled={busy}
              />
            ))}
          </View>
          <Text style={styles.optionLabel}>1日あたりの上限</Text>
          <View style={styles.chips}>
            {NOTIFY_MAX_PER_DAY_OPTIONS.map((count) => (
              <OptionChip
                key={count}
                label={`${count}件`}
                selected={settings.notifyMaxPerDay === count}
                onPress={() => updateMutation.mutate({ notifyMaxPerDay: count })}
                disabled={busy}
              />
            ))}
          </View>
        </View>
      )}
    </>
  );
}

function OptionChip({
  label,
  selected,
  onPress,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, selected && styles.chipSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function RowLabel({ children }: { children: string }) {
  return (
    <Text style={styles.rowLabel}>
      {children}
    </Text>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    container: { padding: 20, gap: 20 },
    section: { fontSize: 16, fontWeight: "600", color: c.ink },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    rowLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: c.ink },
    rowText: { flex: 1, gap: 2 },
    rowHint: { fontSize: 12, color: c.sub },
    notice: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: c.primarySoft,
      borderRadius: 12,
      padding: 12,
    },
    noticeText: { flex: 1, fontSize: 13, color: c.body },
    optionBox: {
      gap: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 14,
    },
    optionLabel: { fontSize: 13, fontWeight: "700", color: c.sub },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
    },
    chipSelected: { borderColor: c.primaryBorder, backgroundColor: c.primarySoft },
    chipText: { fontSize: 14, fontWeight: "600", color: c.body },
    chipTextSelected: { color: c.primaryDark },
    feedbackBox: {
      gap: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 14,
    },
    feedbackHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
    feedbackTitle: { fontSize: 15, fontWeight: "700", color: c.ink },
    feedbackInput: {
      minHeight: 96,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surfaceAlt,
    },
  }),
);
