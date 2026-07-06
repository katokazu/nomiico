import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { Stack } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

const expoConfig = Constants.expoConfig;

const appName = expoConfig?.name ?? "nomiico";
const appVersion = Constants.nativeApplicationVersion ?? expoConfig?.version ?? "0.1.0";
const buildVersion = Constants.nativeBuildVersion ?? "未設定";
const slug = expoConfig?.slug ?? "nomiico";
const scheme = Array.isArray(expoConfig?.scheme)
  ? expoConfig.scheme.join(", ")
  : expoConfig?.scheme ?? "未設定";
const iosBundleIdentifier = expoConfig?.ios?.bundleIdentifier ?? "未設定";
const androidPackage = expoConfig?.android?.package ?? "未設定";
const sdkVersion = expoConfig?.sdkVersion ?? "未設定";

/**
 * 設定配下のアプリ情報画面。
 * app.json / native runtime から読める情報を表示し、利用者が問い合わせ時に確認しやすくする。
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
          <Text style={styles.appSummary}>保存したお店から、今日行く一店を決めるアプリ</Text>
        </View>
      </View>

      <InfoSection title="基本情報">
        <InfoRow label="アプリ名" value={appName} />
        <InfoRow label="バージョン" value={appVersion} />
        <InfoRow label="ビルド" value={buildVersion} />
        <InfoRow label="Expo SDK" value={sdkVersion} />
      </InfoSection>

      <InfoSection title="識別子">
        <InfoRow label="Slug" value={slug} />
        <InfoRow label="Scheme" value={scheme} />
        <InfoRow label="iOS Bundle ID" value={iosBundleIdentifier} />
        <InfoRow label="Android Package" value={androidPackage} />
      </InfoSection>

      <InfoSection title="データ">
        <InfoRow label="保存先" value="端末内 SQLite" />
        <InfoRow label="同期" value="ローカルファースト（将来同期に対応予定）" />
      </InfoSection>
    </ScrollView>
  );
}

function InfoSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.sectionGroup}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.card}>{children}</View>
    </View>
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
    sectionGroup: { gap: 8 },
    sectionTitle: { fontSize: 13, fontWeight: "700", color: c.sub },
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
