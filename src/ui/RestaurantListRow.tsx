import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { DEFAULT_LIST_FIELDS, type ListField } from "@/domain/listFields";
import type { Restaurant, RestaurantViewMode } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { displayName, visitCountLabel } from "@/domain/restaurantDisplay";
import { BusinessStatusLabel } from "@/ui/BusinessStatusLabel";
import { calendarDaysSince, formatDate } from "@/ui/dateLabels";
import { PinBadges } from "@/ui/PinBadges";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";
import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";
import { useStackedLayout } from "@/ui/useStackedLayout";
import { hasPin, type RestaurantRowActions } from "@/ui/useRestaurantRowActions";

const DEFAULT_FIELDS: ReadonlySet<ListField> = new Set(DEFAULT_LIST_FIELDS);

/**
 * 保存タブ/探すタブ共通の店舗一覧行。タップで店舗詳細へ、長押しか「…」でクイックメニューを開く。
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
  fields = DEFAULT_FIELDS,
  matchText,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  actions,
}: {
  restaurant: Restaurant;
  viewMode?: RestaurantViewMode;
  /** 出す項目 (UX04)。参照の変わらない値(useListFields)を渡すこと。 */
  fields?: ReadonlySet<ListField>;
  /** 店名以外で検索に一致したときの理由。 */
  matchText?: string;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  actions?: RestaurantRowActions;
}) {
  const meta = [
    ...(fields.has("genres") ? restaurant.genres.map((genre) => genre.name) : []),
    ...(fields.has("areas") ? restaurant.areas.map((area) => area.name) : []),
    fields.has("budget") ? priceRangeLabel(restaurant.priceRange) : undefined,
    fields.has("visitCount") ? visitCountLabel(restaurant.visitCount) : undefined,
  ]
    .filter(Boolean)
    .join(" / ");
  const dates = [
    fields.has("createdAt") ? savedDaysLabel(restaurant.createdAt) : undefined,
    fields.has("lastVisitedAt")
      ? restaurant.lastVisitedAt
        ? `最終訪問 ${formatDate(restaurant.lastVisitedAt)}`
        : "未訪問"
      : undefined,
  ]
    .filter(Boolean)
    .join("　");
  const memo = fields.has("memo") ? restaurant.memo?.trim().split("\n")[0] : undefined;
  const compact = viewMode === "compact";
  const photo = viewMode === "photo" && fields.has("photo");
  const showActions = !selectionMode && actions;

  // 文字を大きくしているときは、店名の幅を評価に譲らず下に置く (VIEW01)。
  const stacked = useStackedLayout();
  const ratings = (
    <RatingBadges
      restaurant={restaurant}
      showDesire={fields.has("desireLevel")}
      showPersonal={fields.has("personalRating")}
    />
  );

  const checkbox = selectionMode && (
    <Ionicons
      name={selected ? "checkmark-circle" : "ellipse-outline"}
      size={24}
      color={selected ? colors.primary : colors.faint}
    />
  );
  const icons = showActions && (
    <View style={styles.actions}>
      {/* 狭い行では店名を優先し、地図は「…」から開く。 */}
      {!compact && (
        <RowIcon
          icon="map-outline"
          color={colors.sub}
          label="地図を開く"
          onPress={() => actions.onOpenMap(restaurant)}
        />
      )}
      <RowIcon
        icon={restaurant.favorite ? "heart" : "heart-outline"}
        color={restaurant.favorite ? colors.heart : colors.faint}
        label={restaurant.favorite ? "お気に入りから外す" : "お気に入りに入れる"}
        onPress={() => actions.onToggleFavorite(restaurant)}
      />
      <PinButton restaurant={restaurant} actions={actions} />
      <RowIcon
        icon="ellipsis-horizontal"
        color={colors.sub}
        label={`${displayName(restaurant)}のメニュー`}
        onPress={() => actions.onOpenMenu(restaurant)}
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
      onLongPress={showActions ? () => actions.onOpenMenu(restaurant) : undefined}
      accessibilityRole={selectionMode ? "checkbox" : "button"}
      accessibilityState={selectionMode ? { checked: selected } : undefined}
    >
      {photo && (
        <RestaurantCover restaurant={restaurant} style={styles.photo} iconSize={36} />
      )}
      <View style={[styles.main, compact && styles.mainCompact]}>
        {checkbox}
        {!compact && !photo && fields.has("photo") && (
          <RestaurantCover
            restaurant={restaurant}
            style={styles.thumbnail}
            iconSize={18}
            showLabel={false}
          />
        )}
        <View style={styles.text}>
          <View style={styles.titleLine}>
            <Text style={styles.title} numberOfLines={compact ? 2 : undefined}>
              {/* 写真を出さないときも、絵文字で見分けられるようにする。 */}
              {restaurant.emoji && (compact || !fields.has("photo")) ? `${restaurant.emoji} ` : ""}
              {displayName(restaurant)}
            </Text>
            {/* お気に入りは右のハートで示すため、操作できる行では重ねて出さない。 */}
            <StatusIcons
              restaurant={showActions ? { ...restaurant, favorite: false } : restaurant}
            />
          </View>
          {fields.has("pins") && <PinBadges restaurant={restaurant} />}
          <BusinessStatusLabel status={restaurant.businessStatus} />
          {meta.length > 0 && (
            <Text style={styles.meta} numberOfLines={compact ? 1 : undefined}>
              {meta}
            </Text>
          )}
          {!!memo && (
            <Text style={styles.meta} numberOfLines={1}>
              {memo}
            </Text>
          )}
          {compact && !!dates && <Text style={styles.days}>{dates}</Text>}
          {!!matchText && (
            <Text style={styles.match} numberOfLines={2}>
              {matchText}
            </Text>
          )}
        </View>
        {compact ? icons : !stacked && ratings}
      </View>
      {!compact && stacked && ratings}
      {!compact && (
        <View style={styles.footer}>
          <Text style={styles.days}>{dates}</Text>
          {icons}
        </View>
      )}
    </Pressable>
  );
});

/** 短押しは最後に使った種類だけを付け外しし、長押しですべての種類から選ぶ (PIN02)。 */
export function PinButton({
  restaurant,
  actions: { quickPin, onTogglePin, onOpenPins },
}: {
  restaurant: Restaurant;
  actions: Pick<RestaurantRowActions, "quickPin" | "onTogglePin" | "onOpenPins">;
}) {
  const pinned = hasPin(restaurant, quickPin.id);
  const name = quickPin.type?.name ?? "ピン留め";
  const icon = pinIcon(quickPin.type);
  return (
    <RowIcon
      icon={pinned ? icon : (`${icon}-outline` as typeof icon)}
      color={pinned || quickPin.type ? pinColor(quickPin.type?.color) : colors.faint}
      label={pinned ? `${name}を外す` : `${name}を付ける`}
      hint="長押しでピンの種類と期限を選べます"
      onPress={() => onTogglePin(restaurant)}
      onLongPress={() => onOpenPins(restaurant)}
    />
  );
}

function RowIcon({
  icon,
  color,
  label,
  hint,
  onPress,
  onLongPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  label: string;
  hint?: string;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.icon, pressed && { opacity: 0.5 }]}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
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
      flexWrap: "wrap",
      justifyContent: "space-between",
      minHeight: 40,
    },
    days: { fontSize: 12, color: c.faint, flexShrink: 1 },
    actions: { flexDirection: "row", alignItems: "center" },
    icon: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  }),
);
