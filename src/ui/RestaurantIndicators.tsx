import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { StarRating } from "@/ui/StarRating";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 殿堂入り(trophy)/お気に入り(heart)/訪問済み(checkmark)の状態アイコン。
 * 各フラグは独立で、立っているものをすべて並べて表示する。
 */
export function StatusIcons({
  restaurant,
  size = 14,
}: {
  restaurant: Pick<Restaurant, "hallOfFame" | "favorite" | "visited">;
  size?: number;
}) {
  if (!restaurant.hallOfFame && !restaurant.favorite && !restaurant.visited) {
    return null;
  }
  const label = [
    restaurant.hallOfFame && "殿堂入り",
    restaurant.favorite && "お気に入り",
    restaurant.visited && "訪問済み",
  ]
    .filter(Boolean)
    .join("、");
  return (
    <View style={styles.statusRow} accessible accessibilityLabel={label}>
      {restaurant.hallOfFame && <Ionicons name="trophy" size={size} color={colors.gold} />}
      {restaurant.favorite && <Ionicons name="heart" size={size} color={colors.heart} />}
      {restaurant.visited && (
        <Ionicons name="checkmark-circle" size={size} color={colors.success} />
      )}
    </View>
  );
}

/**
 * 行きたい度(walk)/個人的評価(★)のコンパクト表示。一覧行・候補行で共用する。
 * 個人的評価の0は未評価として「−」を出す。
 */
export function RatingBadges({
  restaurant,
  size = 13,
  showDesire = true,
  showPersonal = true,
}: {
  restaurant: Pick<Restaurant, "desireLevel" | "personalRating">;
  size?: number;
  showDesire?: boolean;
  showPersonal?: boolean;
}) {
  const { desireLevel, personalRating } = restaurant;
  return (
    <View style={styles.ratingRow}>
      {showDesire && (
        <View style={styles.ratingItem} accessible accessibilityLabel={`行きたい度${desireLevel}`}>
          <Ionicons name="walk" size={size} color={colors.walk} />
          <Text style={[styles.ratingValue, { fontSize: size }]}>{desireLevel}</Text>
        </View>
      )}
      {showPersonal && (
        <View
          style={styles.ratingItem}
          accessible
          accessibilityLabel={personalRating > 0 ? `個人的評価${personalRating}` : "未評価"}
        >
          <Ionicons name="star" size={size} color={colors.star} />
          <Text style={[styles.ratingValue, { fontSize: size }]}>
            {personalRating > 0 ? personalRating : "−"}
          </Text>
        </View>
      )}
    </View>
  );
}

/**
 * 行きたい度(walk)/個人的評価(★)の5段階固定表示。決定モードの結果カードや
 * 今日の一店など、値が5段階中いくつかを一目で示したい場所で共用する。
 * 個人的評価の0は未評価として「未評価」を出す。
 */
export function RatingSummaryRows({
  restaurant,
  size = 14,
}: {
  restaurant: Pick<Restaurant, "desireLevel" | "personalRating">;
  size?: number;
}) {
  return (
    <View style={styles.summaryRows}>
      <View style={styles.summaryRow}>
        <Text style={styles.summaryLabel}>行きたい度 {restaurant.desireLevel}</Text>
        <StarRating value={restaurant.desireLevel} size={size} symbol="walk" />
      </View>
      <View style={styles.summaryRow}>
        <Text style={styles.summaryLabel}>
          個人的評価{restaurant.personalRating > 0 ? ` ${restaurant.personalRating}` : ""}
        </Text>
        {restaurant.personalRating > 0 ? (
          <StarRating value={restaurant.personalRating} size={size} />
        ) : (
          <Text style={styles.summaryMuted}>未評価</Text>
        )}
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    statusRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    ratingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    ratingItem: { flexDirection: "row", alignItems: "center", gap: 3 },
    ratingValue: { fontWeight: "700", color: c.ink },
    summaryRows: { gap: 4 },
    summaryRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    summaryLabel: { fontSize: 12, fontWeight: "700", color: c.sub, minWidth: 80 },
    summaryMuted: { fontSize: 12, color: c.faint },
  }),
);
