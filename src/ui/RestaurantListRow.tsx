import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Restaurant, RestaurantViewMode } from "@/domain/models";
import { BusinessStatusLabel } from "@/ui/BusinessStatusLabel";
import { calendarDaysSince } from "@/ui/dateLabels";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";
import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";
import type { RestaurantRowActions } from "@/ui/useRestaurantRowActions";

/**
 * 保存タブ/探すタブ共通の店舗一覧行。タップで店舗詳細へ、長押しで削除確認。
 * 地図・お気に入り・ピン留めは行の中のアイコンだけで完結し、詳細へは移らない。
 * 殿堂入りは薄黄色の背景。
 * selectionModeではチェックボックス付きの選択行になり、アイコンを隠してタップを選択切替にする
 * (まとめて操作用。docs/specs/search-tab.md)。
 *
 * 一覧の1行なのでReact.memoで包む。検索ボックスへの入力や選択の切替のたびに
 * 表示中の全行が再レンダーされるのを防ぐ。actionsは画面側の
 * useRestaurantRowActionsが返す参照の変わらない値を渡すこと(でないとmemoが効かない)。
 */
export const RestaurantListRow = memo(function RestaurantListRow({
  restaurant,
  viewMode = "normal",
  matchText,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  actions,
}: {
  restaurant: Restaurant;
  viewMode?: RestaurantViewMode;
  /** 店名以外で検索に一致したときの理由。 */
  matchText?: string;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  actions?: RestaurantRowActions;
}) {
  const meta = [...restaurant.genres.map((g) => g.name), ...restaurant.areas.map((a) => a.name)]
    .filter(Boolean)
    .join(" / ");
  const compact = viewMode === "compact";
  const photo = viewMode === "photo";
  const showActions = !selectionMode && actions;

  const checkbox = selectionMode && (
    <Ionicons
      name={selected ? "checkmark-circle" : "ellipse-outline"}
      size={24}
      color={selected ? colors.primary : colors.faint}
    />
  );
  const icons = showActions && (
    <View style={styles.actions}>
      <RowIcon
        icon="map-outline"
        color={colors.sub}
        label="地図を開く"
        onPress={() => actions.onOpenMap(restaurant)}
      />
      <RowIcon
        icon={restaurant.favorite ? "heart" : "heart-outline"}
        color={restaurant.favorite ? colors.heart : colors.faint}
        label={restaurant.favorite ? "お気に入りから外す" : "お気に入りに入れる"}
        onPress={() => actions.onToggleFavorite(restaurant)}
      />
      <RowIcon
        icon={restaurant.pinnedAt ? "pin" : "pin-outline"}
        color={restaurant.pinnedAt ? colors.primary : colors.faint}
        label={restaurant.pinnedAt ? "ピン留めを外す" : "ピン留めする"}
        onPress={() => actions.onTogglePin(restaurant)}
      />
    </View>
  );

  return (
    <Pressable
      style={[
        styles.row,
        compact && styles.rowCompact,
        restaurant.hallOfFame && styles.rowHof,
        selectionMode && selected && styles.rowSelected,
      ]}
      onPress={() =>
        selectionMode
          ? onToggleSelect?.(restaurant.id)
          : router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })
      }
      onLongPress={showActions ? () => actions.onRequestDelete(restaurant) : undefined}
      accessibilityRole={selectionMode ? "checkbox" : "button"}
      accessibilityState={selectionMode ? { checked: selected } : undefined}
    >
      {photo && (
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.photo} iconSize={36} />
      )}
      <View style={[styles.main, compact && styles.mainCompact]}>
        {checkbox}
        {!compact && !photo && (
          <RestaurantImage
            uri={restaurant.thumbnailUrl}
            style={styles.thumbnail}
            iconSize={18}
            showLabel={false}
          />
        )}
        <View style={styles.text}>
          <View style={styles.titleLine}>
            <Text style={styles.title} numberOfLines={compact ? 1 : undefined}>
              {restaurant.name}
            </Text>
            {/* お気に入りは右のハートで示すため、操作できる行では重ねて出さない。 */}
            <StatusIcons
              restaurant={showActions ? { ...restaurant, favorite: false } : restaurant}
            />
          </View>
          <BusinessStatusLabel status={restaurant.businessStatus} />
          {meta.length > 0 && (
            <Text style={styles.meta} numberOfLines={compact ? 1 : undefined}>
              {meta}
            </Text>
          )}
          {!!matchText && (
            <Text style={styles.match} numberOfLines={2}>
              {matchText}
            </Text>
          )}
        </View>
        {compact ? icons : <RatingBadges restaurant={restaurant} />}
      </View>
      {!compact && (
        <View style={styles.footer}>
          <Text style={styles.days}>{savedDaysLabel(restaurant.createdAt)}</Text>
          {icons}
        </View>
      )}
    </Pressable>
  );
});

function RowIcon({
  icon,
  color,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.icon, pressed && { opacity: 0.5 }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

function savedDaysLabel(createdAt: string): string {
  const days = calendarDaysSince(createdAt);
  if (days === undefined) return "";
  return days === 0 ? "今日保存" : `保存から${days}日`;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: { ...cardSurface(c), borderRadius: 12, padding: 14, paddingBottom: 4 },
    rowCompact: { paddingVertical: 4, paddingRight: 4 },
    rowHof: { ...hofSurface(c) },
    rowSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    photo: {
      width: "100%",
      height: 170,
      borderRadius: 8,
      marginBottom: 10,
      backgroundColor: c.surfaceAlt,
    },
    main: { flexDirection: "row", alignItems: "center", gap: 12 },
    mainCompact: { minHeight: 48, gap: 8 },
    thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: c.surfaceAlt },
    text: { gap: 4, flex: 1 },
    titleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    title: { fontSize: 16, fontWeight: "600", flexShrink: 1, color: c.ink },
    meta: { fontSize: 13, color: c.sub },
    match: { fontSize: 12, color: c.primaryDark, lineHeight: 17 },
    footer: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: 40,
    },
    days: { fontSize: 12, color: c.faint, flexShrink: 1 },
    actions: { flexDirection: "row", alignItems: "center" },
    icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  }),
);
