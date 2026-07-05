import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { cardSurface, hofSurface } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";

/**
 * 保存タブ/探すタブ共通の店舗一覧行。タップで店舗詳細へ、長押しで削除確認。
 * 殿堂入りは薄黄色の背景。
 */
export function RestaurantListRow({ restaurant }: { restaurant: Restaurant }) {
  const queryClient = useQueryClient();
  const meta = [restaurant.genre, restaurant.area].filter(Boolean).join(" / ");

  const deleteMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.delete(restaurant.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
    },
  });

  const confirmDelete = () =>
    Alert.alert(
      "お店を削除",
      `「${restaurant.name}」を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
      ],
    );

  return (
    <Pressable
      style={[styles.row, restaurant.hallOfFame && styles.rowHof]}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })}
      onLongPress={confirmDelete}
      disabled={deleteMutation.isPending}
    >
      <RestaurantImage
        uri={restaurant.thumbnailUrl}
        style={styles.thumbnail}
        iconSize={18}
        showLabel={false}
      />
      <View style={styles.rowMain}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} />
        </View>
        {meta.length > 0 && <Text style={styles.rowMeta}>{meta}</Text>}
        <Text style={styles.rowDays}>{daysAgoLabel(restaurant.createdAt)}</Text>
      </View>
      <RatingBadges restaurant={restaurant} />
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
    ...cardSurface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderRadius: 12,
    padding: 14,
  },
  rowHof: { ...hofSurface },
  thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: "#E5E7EB" },
  rowMain: { gap: 4, flex: 1, marginRight: 12 },
  rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  rowTitle: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
  rowMeta: { fontSize: 13, color: "#6B7280" },
  rowDays: { fontSize: 12, color: "#9CA3AF" },
});
