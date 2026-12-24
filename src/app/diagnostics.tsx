import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { collectDiagnostics } from "@/services/diagnostics/collect";
import {
  buildDiagnostics,
  buildDiagnosticsText,
  statusLabel,
  type DiagnosticItem,
  type DiagnosticStatus,
} from "@/services/diagnostics/diagnostics";
import { Button } from "@/ui/Button";
import { cardSurface, colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

const ICONS: Record<DiagnosticStatus, React.ComponentProps<typeof Ionicons>["name"]> = {
  ok: "checkmark-circle",
  attention: "alert-circle",
  unknown: "help-circle-outline",
};

const ACTIONS: Record<NonNullable<DiagnosticItem["action"]>, { label: string; run: () => void }> = {
  "missing-images": {
    label: "表示できない写真を見る",
    run: () => router.push("/missing-images"),
  },
  "data-io": { label: "書き出しを開く", run: () => router.push("/data-io") },
  "notification-settings": { label: "端末の設定を開く", run: () => void Linking.openSettings() },
  trash: { label: "ゴミ箱を開く", run: () => router.push("/trash") },
};

/** アプリ内診断 (docs/specs/follow-up/data-protection.md SAFE06)。端末の中だけで調べ、送信はしない。 */
export default function DiagnosticsScreen() {
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["diagnostics"],
    queryFn: async () => buildDiagnostics(await collectDiagnostics()),
    gcTime: 0,
  });
  const text = data ? buildDiagnosticsText(data) : "";

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.note}>
        端末の中だけで調べます。結果がどこかへ送られることはありません。
      </Text>
      {isFetching && <ActivityIndicator color={colors.primary} />}
      {!isFetching &&
        data?.map((item) => (
          <View key={item.key} style={styles.card}>
            <View style={styles.head}>
              <Ionicons
                name={ICONS[item.status]}
                size={18}
                color={item.status === "attention" ? colors.danger : colors.sub}
              />
              <Text style={styles.label}>{item.label}</Text>
              <Text style={[styles.status, item.status === "attention" && styles.attention]}>
                {statusLabel(item.status)}
              </Text>
            </View>
            <Text style={styles.value}>{item.value}</Text>
            {item.advice && <Text style={styles.advice}>{item.advice}</Text>}
            {item.action && (
              <Pressable
                style={styles.link}
                onPress={ACTIONS[item.action].run}
                accessibilityRole="button"
              >
                <Text style={styles.linkLabel}>{ACTIONS[item.action].label}</Text>
              </Pressable>
            )}
          </View>
        ))}
      <Button
        label={isFetching ? "調べています..." : "もう一度検査する"}
        icon="refresh"
        variant="secondary"
        onPress={() => void refetch()}
        disabled={isFetching}
      />
      {!!text && !isFetching && (
        <View style={styles.card}>
          <Text style={styles.label}>お問い合わせに添える文面</Text>
          <Text style={styles.advice}>
            お店の名前・写真・メモ・URLは入っていません。内容を確かめてからコピーしてください。
          </Text>
          <Text style={styles.text} selectable>
            {text}
          </Text>
          <Button
            label="コピーする"
            icon="copy-outline"
            variant="secondary"
            onPress={() =>
              void Clipboard.setStringAsync(text)
                .then(() => showToast("コピーしました"))
                .catch(() => showToast("コピーできませんでした"))
            }
          />
        </View>
      )}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 12 },
    note: { fontSize: 13, lineHeight: 20, color: c.sub },
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 6 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
    label: { flex: 1, fontSize: 14, fontWeight: "700", color: c.ink },
    status: { fontSize: 12, fontWeight: "700", color: c.sub },
    attention: { color: c.danger },
    value: { fontSize: 14, lineHeight: 20, color: c.body },
    advice: { fontSize: 12, lineHeight: 18, color: c.sub },
    text: {
      fontSize: 12,
      lineHeight: 18,
      color: c.body,
      backgroundColor: c.surfaceAlt,
      borderRadius: radii.sm,
      padding: 10,
    },
    link: { minHeight: 48, justifyContent: "center" },
    linkLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
