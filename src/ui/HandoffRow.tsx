import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { HandoffRestaurant } from "@/domain/handoff";
import { formatDate } from "@/ui/dateLabels";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { StatusIcons } from "@/ui/RestaurantIndicators";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, colors, themedStyles } from "@/ui/theme";

/**
 * 手渡し中の候補の1行。許可された値だけを受け取る。
 * 詳しい表示はその場で開き、ほかの画面・リンク・編集へは移らない。
 */
export function HandoffRow({
  restaurant,
  badge,
  selected = false,
  disabled = false,
  result,
  onPress,
}: {
  restaurant: HandoffRestaurant;
  /** 順位の番号など。 */
  badge?: string;
  selected?: boolean;
  disabled?: boolean;
  /** 得票・得点。 */
  result?: string;
  onPress?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { desireLevel, personalRating, hallOfFame, favorite, visitCount, memo } = restaurant;
  const meta = [
    ...restaurant.genres.map((genre) => genre.name),
    ...restaurant.areas.map((area) => area.name),
    restaurant.budget,
  ]
    .filter(Boolean)
    .join(" / ");
  const hasMore =
    desireLevel !== undefined ||
    personalRating !== undefined ||
    visitCount !== undefined ||
    !!memo ||
    !!restaurant.thumbnailUrl;

  return (
    <View style={[styles.card, selected && styles.selected]}>
      <Pressable
        style={styles.row}
        onPress={onPress}
        disabled={disabled || !onPress}
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityState={{ selected, disabled }}
      >
        {badge && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        )}
        {restaurant.thumbnailUrl && (
          <RestaurantCover
            restaurant={restaurant}
            style={styles.thumb}
            iconSize={16}
            showLabel={false}
          />
        )}
        <View style={styles.text}>
          <View style={styles.nameLine}>
            <Text style={styles.name}>{restaurant.name}</Text>
            <StatusIcons
              restaurant={{ hallOfFame: !!hallOfFame, favorite: !!favorite, visited: false }}
              size={13}
            />
          </View>
          {meta.length > 0 && <Text style={styles.meta}>{meta}</Text>}
        </View>
        {result && <Text style={styles.result}>{result}</Text>}
        {hasMore && (
          <Pressable
            onPress={() => setOpen((current) => !current)}
            style={styles.more}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={`${restaurant.name}を詳しく見る`}
          >
            <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.sub} />
          </Pressable>
        )}
      </Pressable>
      {open && (
        <View style={styles.details}>
          {restaurant.thumbnailUrl && (
            <RestaurantCover restaurant={restaurant} style={styles.photo} iconSize={36} />
          )}
          {desireLevel !== undefined && (
            <View style={styles.fact}>
              <Text style={styles.factLabel}>行きたい度</Text>
              <StarRating value={desireLevel} size={14} symbol="walk" />
            </View>
          )}
          {personalRating !== undefined && (
            <View style={styles.fact}>
              <Text style={styles.factLabel}>個人的評価</Text>
              {personalRating > 0 ? (
                <StarRating value={personalRating} size={14} />
              ) : (
                <Text style={styles.meta}>未評価</Text>
              )}
            </View>
          )}
          {visitCount !== undefined && (
            <Text style={styles.meta}>
              訪問 {visitCount}回
              {restaurant.lastVisitedAt ? `（最後は${formatDate(restaurant.lastVisitedAt)}）` : ""}
            </Text>
          )}
          {!!memo && <Text style={styles.memo}>{memo}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    card: { ...cardSurface(c), borderRadius: 14 },
    selected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 56,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    badge: {
      minWidth: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: c.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeText: { fontSize: 13, fontWeight: "800", color: c.onPrimary },
    thumb: { width: 44, height: 44, borderRadius: 10, backgroundColor: c.surfaceAlt },
    text: { flex: 1, gap: 2 },
    nameLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    name: { fontSize: 15, fontWeight: "700", flexShrink: 1, color: c.ink },
    meta: { fontSize: 13, color: c.sub, lineHeight: 18 },
    result: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    details: { gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
    photo: { width: "100%", height: 160, borderRadius: 10 },
    fact: { flexDirection: "row", alignItems: "center", gap: 8 },
    factLabel: { fontSize: 12, fontWeight: "700", color: c.sub, minWidth: 76 },
    memo: { fontSize: 13, color: c.body, lineHeight: 19 },
  }),
);
