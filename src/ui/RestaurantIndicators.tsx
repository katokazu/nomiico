import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { StarRating } from "@/ui/StarRating";

/**
 * 殿堂入り(trophy)/訪問済み(checkmark)の状態アイコン。
 * 両フラグは独立で、両方立っていれば両方並べて表示する。
 */
export function StatusIcons({
  restaurant,
  size = 14,
}: {
  restaurant: Pick<Restaurant, "hallOfFame" | "visited">;
  size?: number;
}) {
  if (!restaurant.hallOfFame && !restaurant.visited) {
    return null;
  }
  return (
    <View style={styles.statusRow}>
      {restaurant.hallOfFame && <Ionicons name="trophy" size={size} color="#D97706" />}
      {restaurant.visited && <Ionicons name="checkmark-circle" size={size} color="#059669" />}
    </View>
  );
}

/**
 * 行きたい度(★)とお気に入り度(♥)のコンパクト表示。一覧行・候補行で共用する。
 * お気に入り度0は未評価として「−」を出す。
 */
export function RatingBadges({
  restaurant,
  size = 13,
}: {
  restaurant: Pick<Restaurant, "desireLevel" | "favoriteLevel">;
  size?: number;
}) {
  return (
    <View style={styles.ratingRow}>
      <View style={styles.ratingItem}>
        <Ionicons name="star" size={size} color="#F59E0B" />
        <Text style={[styles.ratingValue, { fontSize: size }]}>{restaurant.desireLevel}</Text>
      </View>
      <View style={styles.ratingItem}>
        <Ionicons name="heart" size={size} color="#EF4444" />
        <Text style={[styles.ratingValue, { fontSize: size }]}>
          {restaurant.favoriteLevel > 0 ? restaurant.favoriteLevel : "−"}
        </Text>
      </View>
    </View>
  );
}

/**
 * 行きたい度(★)/お気に入り度(♥)の5段階固定表示。決定モードの結果カードや
 * 今日の一店など、値が5段階中いくつかを一目で示したい場所で共用する。
 * お気に入り度0は未評価として「未評価」を出す。
 */
export function RatingSummaryRows({
  restaurant,
  size = 14,
}: {
  restaurant: Pick<Restaurant, "desireLevel" | "favoriteLevel">;
  size?: number;
}) {
  return (
    <View style={styles.summaryRows}>
      <View style={styles.summaryRow}>
        <Text style={styles.summaryLabel}>行きたい度</Text>
        <StarRating value={restaurant.desireLevel} size={size} />
      </View>
      <View style={styles.summaryRow}>
        <Text style={styles.summaryLabel}>お気に入り度</Text>
        {restaurant.favoriteLevel > 0 ? (
          <StarRating value={restaurant.favoriteLevel} size={size} symbol="heart" />
        ) : (
          <Text style={styles.summaryMuted}>未評価</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  ratingItem: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingValue: { fontWeight: "700", color: "#374151" },
  summaryRows: { gap: 4 },
  summaryRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  summaryLabel: { fontSize: 12, fontWeight: "700", color: "#6B7280", width: 76 },
  summaryMuted: { fontSize: 12, color: "#9CA3AF" },
});
