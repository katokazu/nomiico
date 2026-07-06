import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { Stack } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

const expoConfig = Constants.expoConfig;

const appName = expoConfig?.name ?? "nomiico";
const appVersion = Constants.nativeApplicationVersion ?? expoConfig?.version ?? "0.1.0";
const appSummary = "保存したお店から、今日行く一店を決めるアプリ";
const copyright = `Copyright (c) 2026 ${appName}.`;

/**
 * 設定配下のアプリ情報画面。
 * 利用者向けに、説明・バージョン・コピーライトだけを表示する。
 */
export default function AppInfoScreen() {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: "アプリ情報" }} />

      <View style={styles.hero}>
        <View style={styles.iconCircle}>
          <Ionicons name="restaurant-outline" size={30} color={colors.onPrimary} />
        </View>
        <View style={styles.heroText}>
          <Text style={styles.appName} selectable>
            {appName}
          </Text>
          <Text style={styles.appSummary}>{appSummary}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <InfoRow label="バージョン" value={appVersion} />
        <InfoRow label="コピーライト" value={copyright} />
      </View>
    </ScrollView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} selectable>
        {value}
      </Text>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 18 },
    hero: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 16,
    },
    iconCircle: {
      width: 56,
      height: 56,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.primary,
    },
    heroText: { flex: 1, gap: 4 },
    appName: { fontSize: 22, fontWeight: "800", color: c.ink },
    appSummary: { fontSize: 13, lineHeight: 18, color: c.sub },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      overflow: "hidden",
    },
    infoRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: 48,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    infoLabel: { width: 116, fontSize: 13, fontWeight: "700", color: c.sub },
    infoValue: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: c.ink },
  }),
);
