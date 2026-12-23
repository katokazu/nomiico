import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Restaurant, Visit } from "@/domain/models";
import { formatDate } from "@/ui/dateLabels";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";

/**
 * タップでその記録の編集画面(visit-form)へ。店舗詳細へは飛ばさない。選択モードでは選択切替。
 * タイムラインの1行なのでReact.memoで包み、選択の切替で全行が再レンダーされるのを防ぐ。
 */
export const TimelineVisitCard = memo(function TimelineVisitCard({
  visit,
  restaurant,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  showYear = false,
}: {
  visit: Visit;
  restaurant: Restaurant | null;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  /** 月の見出しがない一覧(検索結果)で、年まで出す。 */
  showYear?: boolean;
}) {
  const imageUri = visit.photoUri ?? restaurant?.thumbnailUrl;
  return (
    <Pressable
      style={[
        styles.card,
        restaurant?.hallOfFame && styles.cardHof,
        selectionMode && selected && styles.cardSelected,
      ]}
      onPress={() =>
        selectionMode
          ? onToggleSelect?.(visit.id)
          : router.push({ pathname: "/visit-form" as never, params: { visitId: visit.id } })
      }
    >
      <View style={styles.cardHeader}>
        {selectionMode && (
          <Ionicons
            name={selected ? "checkmark-circle" : "ellipse-outline"}
            size={24}
            color={selected ? colors.primary : colors.faint}
            style={styles.checkbox}
          />
        )}
        <RestaurantImage uri={imageUri} style={styles.thumbnail} iconSize={18} showLabel={false} />
        <View style={styles.cardTitleBlock}>
          <Text style={styles.date}>{showYear ? formatDate(visit.visitedAt) : dateLabel(visit.visitedAt)}</Text>
          <Text style={styles.name}>{restaurant?.name ?? "削除されたお店"}</Text>
          {!!restaurant && (
            <Text style={styles.meta}>
              {[...restaurant.genres.map((g) => g.name), ...restaurant.areas.map((a) => a.name)]
                .filter(Boolean)
                .join(" / ")}
            </Text>
          )}
        </View>
        {visit.rating !== undefined && <StarRating value={visit.rating} size={16} />}
      </View>
      {!!visit.companion && <Text style={styles.companion}>一緒に: {visit.companion}</Text>}
      {!!visit.memo && <Text style={styles.memo}>{visit.memo}</Text>}
      {!!visit.revisit && <Text style={styles.revisit}>{revisitLabel(visit.revisit)}</Text>}
    </Pressable>
  );
});

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function revisitLabel(revisit: Visit["revisit"]): string {
  if (revisit === "yes") return "また行きたい";
  if (revisit === "meh") return "うーん";
  return "もういい";
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 8 },
    cardHof: { ...hofSurface(c) },
    cardSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    cardHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
    checkbox: { marginRight: -2 },
    thumbnail: { width: 56, height: 56, borderRadius: 10, backgroundColor: c.surfaceAlt },
    cardTitleBlock: { flex: 1, gap: 3 },
    date: { fontSize: 12, color: c.faint, fontWeight: "700" },
    name: { fontSize: 17, fontWeight: "800", color: c.ink },
    meta: { fontSize: 12, color: c.sub },
    companion: { fontSize: 13, color: c.body },
    memo: { fontSize: 14, color: c.body, lineHeight: 20 },
    revisit: {
      alignSelf: "flex-start",
      fontSize: 12,
      color: c.goldDeep,
      backgroundColor: c.goldSoft,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 999,
      overflow: "hidden",
      fontWeight: "700",
    },
  }),
);
