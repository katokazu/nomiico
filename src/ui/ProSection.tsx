import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { showProUpsell, type ProUpsellReason } from "@/services/entitlement/upsell";
import { colors, themedStyles } from "@/ui/theme";

/**
 * Proゲート付きセクション (docs/specs/stats-dashboard.md、docs/specs/annual-review.md)。
 * 未購入でも中身は薄く見せ(価値のプレビュー)、操作だけを塞いでロック訴求を重ねる。
 * 購入するとそのまま実データが使える。振り返り(統計)と年間振り返りで共通に使う。
 */
export function ProSection({
  title,
  icon,
  isPro,
  upsellReason,
  children,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  isPro: boolean;
  upsellReason: ProUpsellReason;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={18} color={colors.primary} />
        <Text style={styles.sectionTitle}>{title}</Text>
        {!isPro && (
          <View style={styles.proBadge}>
            <Ionicons name="star" size={11} color={colors.onPrimary} />
            <Text style={styles.proBadgeText}>Pro</Text>
          </View>
        )}
      </View>
      {isPro ? (
        children
      ) : (
        <View style={styles.locked}>
          <View style={styles.lockedBody} pointerEvents="none">
            {children}
          </View>
          <Pressable style={styles.lockOverlay} onPress={() => showProUpsell(upsellReason)}>
            <View style={styles.lockPill}>
              <Ionicons name="lock-closed" size={14} color={colors.primary} />
              <Text style={styles.lockText}>Pro で見る</Text>
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    section: { gap: 12 },
    sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    sectionTitle: { fontSize: 16, fontWeight: "800", color: c.ink, flex: 1 },
    proBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      backgroundColor: c.primary,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    proBadgeText: { fontSize: 11, fontWeight: "800", color: c.onPrimary },
    // 中身が1行の空状態だと、重ねた「Pro で見る」のピルより低くなってはみ出し・切れが起きるため、
    // ピルが収まる高さを確保して中身を縦中央に置く。
    locked: { minHeight: 72, justifyContent: "center" },
    lockedBody: { opacity: 0.25 },
    lockOverlay: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    lockPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.primaryBorder,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    lockText: { fontSize: 13, fontWeight: "800", color: c.primary },
  }),
);
