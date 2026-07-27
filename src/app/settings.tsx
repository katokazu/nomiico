import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { submitFeedback } from "@/services/contact";
import { Button } from "@/ui/Button";
import { useThemeMode } from "@/ui/ThemeContext";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 設定画面 (docs/specs/home-and-decision-ux.md #設定とその入口)。
 * ホーム右上の歯車から入る。閲覧履歴は独立タブに置く。
 *
 * TODO(実装): 通知(ON/OFF・時間帯・頻度)、データ取り込み・書き出し、
 * アカウント連携(MVPは将来プレースホルダのみ)。
 */
export default function SettingsScreen() {
  const { mode, setMode } = useThemeMode();
  const [feedback, setFeedback] = useState("");
  const queryClient = useQueryClient();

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
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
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
      <Text style={styles.section}>通知</Text>
      <Text style={styles.section}>データ</Text>
      <Pressable style={styles.row} onPress={() => router.push("/organize" as never)}>
        <Ionicons name="pricetags-outline" size={20} color={colors.sub} />
        <RowLabel>ラベルの整理（ジャンル・エリア・タグ）</RowLabel>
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
      <Text style={styles.section}>Pro</Text>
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
  );
}

function RowLabel({ children }: { children: string }) {
  return (
    <Text style={styles.rowLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
      {children}
    </Text>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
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
