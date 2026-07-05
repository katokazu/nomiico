import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, Visit } from "@/domain/models";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, hofSurface } from "@/ui/theme";

/**
 * 記録タブ「思い出」(docs/specs/home-and-decision-ux.md #記録タブ思い出)。
 * 訪問を月別タイムラインで表示する。星評価のみの記録でも成立し、任意のメモはカード上で読む。
 */
export default function RecordsScreen() {
  const { data: rows, isLoading } = useQuery({
    queryKey: ["visits", "timeline"],
    queryFn: loadTimelineRows,
  });

  if (!isLoading && (rows?.length ?? 0) === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyTitle}>記録はまだありません</Text>
        <Text style={styles.empty}>
          行ったお店の星やメモが、ここに思い出として残ります。
        </Text>
        <Button label="今日の一店を見る" onPress={() => router.push("/")} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={rows ?? []}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        renderItem={({ item }) =>
          item.type === "month" ? (
            <Text style={styles.month}>{item.label}</Text>
          ) : (
            <VisitCard visit={item.visit} restaurant={item.restaurant} />
          )
        }
      />
    </View>
  );
}

type TimelineRow =
  | { type: "month"; key: string; label: string }
  | { type: "visit"; key: string; visit: Visit; restaurant: Restaurant | null };

async function loadTimelineRows(): Promise<TimelineRow[]> {
  const visits = await localSqliteRepository.visits.listRecent();
  const restaurantIds = [...new Set(visits.map((visit) => visit.restaurantId))];
  const restaurants = await Promise.all(
    restaurantIds.map((id) => localSqliteRepository.restaurants.findById(id)),
  );
  const restaurantById = new Map(
    restaurantIds.map((id, index) => [id, restaurants[index] ?? null]),
  );

  const rows: TimelineRow[] = [];
  let currentMonth = "";
  for (const visit of visits) {
    const monthKey = monthLabel(visit.visitedAt);
    if (monthKey !== currentMonth) {
      currentMonth = monthKey;
      rows.push({ type: "month", key: `month-${monthKey}`, label: monthKey });
    }
    rows.push({
      type: "visit",
      key: visit.id,
      visit,
      restaurant: restaurantById.get(visit.restaurantId) ?? null,
    });
  }
  return rows;
}

/** タップでその記録の編集画面(visit-form)へ。店舗詳細へは飛ばさない。 */
function VisitCard({ visit, restaurant }: { visit: Visit; restaurant: Restaurant | null }) {
  const imageUri = visit.photoUri ?? restaurant?.thumbnailUrl;
  return (
    <Pressable
      style={[styles.card, restaurant?.hallOfFame && styles.cardHof]}
      onPress={() =>
        router.push({ pathname: "/visit-form" as never, params: { visitId: visit.id } })
      }
    >
      <View style={styles.cardHeader}>
        <RestaurantImage uri={imageUri} style={styles.thumbnail} iconSize={18} showLabel={false} />
        <View style={styles.cardTitleBlock}>
          <Text style={styles.date}>{dateLabel(visit.visitedAt)}</Text>
          <Text style={styles.name}>{restaurant?.name ?? "削除されたお店"}</Text>
          {!!restaurant && (
            <Text style={styles.meta}>
              {[restaurant.genre, restaurant.area].filter(Boolean).join(" / ")}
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
}

function monthLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}年${date.getMonth() + 1}月`;
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function revisitLabel(revisit: Visit["revisit"]): string {
  if (revisit === "yes") return "また行きたい";
  if (revisit === "meh") return "うーん";
  return "もういい";
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20 },
  emptyContainer: { flex: 1, padding: 20, justifyContent: "center", gap: 14 },
  emptyTitle: { fontSize: 20, fontWeight: "800", textAlign: "center" },
  empty: { fontSize: 14, color: "#6B7280", textAlign: "center", lineHeight: 21 },
  list: { gap: 10, paddingVertical: 20 },
  month: { fontSize: 13, color: "#6B7280", fontWeight: "800", marginTop: 8 },
  card: { ...cardSurface, borderRadius: 12, padding: 14, gap: 8 },
  cardHof: { ...hofSurface },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  thumbnail: { width: 56, height: 56, borderRadius: 10, backgroundColor: "#E5E7EB" },
  cardTitleBlock: { flex: 1, gap: 3 },
  date: { fontSize: 12, color: "#9CA3AF", fontWeight: "700" },
  name: { fontSize: 17, fontWeight: "800" },
  meta: { fontSize: 12, color: "#6B7280" },
  companion: { fontSize: 13, color: "#4B5563" },
  memo: { fontSize: 14, color: "#374151", lineHeight: 20 },
  revisit: {
    alignSelf: "flex-start",
    fontSize: 12,
    color: "#B45309",
    backgroundColor: "#FEF3C7",
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: "hidden",
    fontWeight: "700",
  },
});
