import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";

import type { Restaurant } from "@/domain/models";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";

/**
 * 保存タブ/探すタブ共通の店舗一覧行。タップで店舗詳細へ、長押しで削除確認。
 * 殿堂入りは薄黄色の背景。
 * selectionModeではチェックボックス付きの選択行になり、タップは選択切替に変わる
 * (まとめて削除/アーカイブ用。docs/specs/search-tab.md)。
 *
 * 一覧の1行なのでReact.memoで包む。検索ボックスへの入力や選択の切替のたびに
 * 表示中の全行が再レンダーされるのを防ぐ。propsのコールバックは呼び出し側で
 * useCallback等により安定させること(でないとmemoが効かない)。
 * 削除のmutationは行ごとに持たず、画面側のuseDeleteRestaurantから受け取る。
 */
export const RestaurantListRow = memo(function RestaurantListRow({
  restaurant,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  onRequestDelete,
}: {
  restaurant: Restaurant;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onRequestDelete?: (restaurant: Restaurant) => void;
}) {
  const meta = [...restaurant.genres.map((g) => g.name), ...restaurant.areas.map((a) => a.name)]
    .filter(Boolean)
    .join(" / ");

  return (
    <Pressable
      style={[
        styles.row,
        restaurant.hallOfFame && styles.rowHof,
        selectionMode && selected && styles.rowSelected,
      ]}
      onPress={() =>
        selectionMode
          ? onToggleSelect?.(restaurant.id)
          : router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })
      }
      onLongPress={selectionMode ? undefined : () => onRequestDelete?.(restaurant)}
    >
      {selectionMode && (
        <Ionicons
          name={selected ? "checkmark-circle" : "ellipse-outline"}
          size={24}
          color={selected ? colors.primary : colors.faint}
        />
      )}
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
});

function daysAgoLabel(createdAt: string): string {
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24)),
  );
  return days === 0 ? "今日保存" : `保存から${days}日`;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      borderRadius: 12,
      padding: 14,
    },
    rowHof: { ...hofSurface(c) },
    rowSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: c.surfaceAlt },
    rowMain: { gap: 4, flex: 1, marginRight: 12 },
    rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    rowTitle: { fontSize: 16, fontWeight: "600", flexShrink: 1, color: c.ink },
    rowMeta: { fontSize: 13, color: c.sub },
    rowDays: { fontSize: 12, color: c.faint },
  }),
);
