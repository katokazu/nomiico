import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { StarRating } from "@/ui/StarRating";

/** 保存タブ/探すタブ共通の店舗一覧行。タップで店舗詳細へ。殿堂入りは薄黄色の背景。 */
export function RestaurantListRow({ restaurant }: { restaurant: Restaurant }) {
  const meta = [restaurant.genre, restaurant.area].filter(Boolean).join(" / ");

  return (
    <Pressable
      style={[styles.row, restaurant.hallOfFame && styles.rowHof]}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })}
    >
      {!!restaurant.thumbnailUrl && (
        <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.thumbnail} />
      )}
      <View style={styles.rowMain}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle}>{restaurant.name}</Text>
          {restaurant.hallOfFame && <Ionicons name="trophy" size={14} color="#D97706" />}
          {restaurant.visited && !restaurant.hallOfFame && (
            <Ionicons name="checkmark-circle" size={14} color="#059669" />
          )}
        </View>
        {meta.length > 0 && <Text style={styles.rowMeta}>{meta}</Text>}
        <Text style={styles.rowDays}>{daysAgoLabel(restaurant.createdAt)}</Text>
      </View>
      <StarRating value={restaurant.desireLevel} size={14} />
    </Pressable>
  );
}

function daysAgoLabel(createdAt: string): string {
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24)),
  );
  return days === 0 ? "今日保存" : `保存から${days}日`;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    padding: 14,
  },
  rowHof: { backgroundColor: "#FEF9C3" },
  thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: "#E5E7EB" },
  rowMain: { gap: 4, flex: 1, marginRight: 12 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowTitle: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
  rowMeta: { fontSize: 13, color: "#6B7280" },
  rowDays: { fontSize: 12, color: "#9CA3AF" },
});
