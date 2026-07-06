import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import { useThemeMode } from "@/ui/ThemeContext";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 設定画面 (docs/specs/home-and-decision-ux.md #設定とその入口)。
 * ホーム右上の歯車から入る。閲覧履歴は独立タブに置く。
 *
 * TODO(実装): 通知(ON/OFF・時間帯・頻度)、データ(CSV取り込み・エクスポート)、
 * アカウント連携(MVPは将来プレースホルダのみ)。
 */
export default function SettingsScreen() {
  const { mode, setMode } = useThemeMode();

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      <Text style={styles.section}>表示</Text>
      <View style={styles.row}>
        <Ionicons name="moon-outline" size={20} color={colors.sub} />
        <Text style={styles.rowLabel}>ダークモード</Text>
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
        <Text style={styles.rowLabel}>ラベルの整理（ジャンル・エリア・タグ）</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.faint} />
      </Pressable>
      <Text style={styles.section}>アカウント連携</Text>
      <Text style={styles.section}>アプリ情報</Text>
      <Pressable style={styles.row} onPress={() => router.push("/app-info" as never)}>
        <Ionicons name="information-circle-outline" size={20} color={colors.sub} />
        <Text style={styles.rowLabel}>アプリ情報</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.faint} />
      </Pressable>
    </ScrollView>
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
  }),
);
