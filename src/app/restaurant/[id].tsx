import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, Visit } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { ToggleBadge } from "@/ui/ToggleBadge";

/**
 * 店舗詳細 (docs/specs/home-and-decision-ux.md #店舗詳細)。
 * 全データを見返し、行きたい度変更・訪問記録・訪問履歴確認をここで行える。
 */
export default function RestaurantDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();

  const { data: restaurant, isLoading } = useQuery({
    queryKey: ["restaurants", id],
    queryFn: () => localSqliteRepository.restaurants.findById(id),
    enabled: !!id,
  });

  const { data: visits } = useQuery({
    queryKey: ["visits", id],
    queryFn: () => localSqliteRepository.visits.listByRestaurant(id),
    enabled: !!id,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["restaurants"] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
  };

  const desireMutation = useMutation({
    mutationFn: (desireLevel: number) =>
      localSqliteRepository.restaurants.update(id, { desireLevel }),
    onSuccess: invalidate,
  });

  const favoriteMutation = useMutation({
    mutationFn: (favoriteLevel: number) =>
      localSqliteRepository.restaurants.update(id, { favoriteLevel }),
    onSuccess: invalidate,
  });

  const hallOfFameMutation = useMutation({
    mutationFn: () =>
      localSqliteRepository.restaurants.update(id, { hallOfFame: !restaurant?.hallOfFame }),
    onSuccess: invalidate,
  });

  const visitedMutation = useMutation({
    mutationFn: () =>
      localSqliteRepository.restaurants.update(id, { visited: !restaurant?.visited }),
    onSuccess: invalidate,
  });

  const archiveMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.setArchived(id, !restaurant?.archived),
    onSuccess: invalidate,
  });

  const decideMutation = useMutation({
    mutationFn: async (current: Restaurant) => {
      const session = await localSqliteRepository.decisions.startSession("gacha", {
        includeVisited: true,
      });
      await localSqliteRepository.decisions.complete(session.id, current.id);
      return session.id;
    },
    onSuccess: (sessionId, current) => {
      invalidate();
      router.push({
        pathname: "/decide/result",
        params: { sessionId, restaurantId: current.id },
      });
    },
  });

  if (isLoading) {
    return <View style={styles.container} />;
  }

  if (!restaurant) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>お店が見つかりませんでした。</Text>
      </View>
    );
  }

  const meta = [
    restaurant.genre,
    restaurant.area,
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{restaurant.name}</Text>
        {!!meta && <Text style={styles.meta}>{meta}</Text>}
        {restaurant.tags.length > 0 && (
          <View style={styles.tagRow}>
            {restaurant.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} size="sm" />
            ))}
          </View>
        )}
        <View style={styles.ratingRow}>
          <Text style={styles.label}>行きたい度</Text>
          <StarRating
            value={restaurant.desireLevel}
            onChange={(value) => desireMutation.mutate(value)}
          />
        </View>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>お気に入り度</Text>
          <StarRating
            value={restaurant.favoriteLevel}
            onChange={(value) => favoriteMutation.mutate(value)}
            allowClear
          />
        </View>
        <View style={styles.badgeRow}>
          <ToggleBadge
            icon="trophy"
            label="殿堂入り"
            active={restaurant.hallOfFame}
            activeColor="#D97706"
            onPress={() => hallOfFameMutation.mutate()}
            disabled={hallOfFameMutation.isPending}
          />
          <ToggleBadge
            icon="checkmark-circle"
            label="訪問済み"
            active={restaurant.visited}
            activeColor="#059669"
            onPress={() => visitedMutation.mutate()}
            disabled={visitedMutation.isPending}
          />
        </View>
      </View>

      <View style={styles.actions}>
        <Button
          label="ここにする"
          onPress={() => decideMutation.mutate(restaurant)}
          disabled={decideMutation.isPending}
        />
        <Button
          label="行った記録をつける"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/visit-form" as never,
              params: { restaurantId: restaurant.id },
            })
          }
        />
        <View style={styles.inlineActions}>
          <Button
            label="編集"
            variant="secondary"
            onPress={() =>
              router.push({ pathname: "/restaurant-form", params: { id: restaurant.id } })
            }
          />
          <Button
            label={restaurant.archived ? "戻す" : "アーカイブ"}
            variant="secondary"
            onPress={() => archiveMutation.mutate()}
          />
        </View>
        {!!restaurant.sourceUrl && (
          <Button
            label="連携元を開く"
            variant="secondary"
            onPress={() => Linking.openURL(restaurant.sourceUrl!)}
          />
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>訪問履歴</Text>
        {(visits?.length ?? 0) === 0 ? (
          <Text style={styles.body}>まだ訪問記録はありません。</Text>
        ) : (
          visits!.map((visit) => <VisitRow key={visit.id} visit={visit} />)
        )}
      </View>
    </ScrollView>
  );
}

function VisitRow({ visit }: { visit: Visit }) {
  return (
    <View style={styles.visitRow}>
      <View style={styles.visitHeader}>
        <Text style={styles.visitDate}>{dateLabel(visit.visitedAt)}</Text>
        {visit.rating !== undefined && <StarRating value={visit.rating} size={15} />}
      </View>
      {!!visit.companion && <Text style={styles.visitMeta}>一緒に: {visit.companion}</Text>}
      {!!visit.memo && <Text style={styles.visitMemo}>{visit.memo}</Text>}
      {!!visit.revisit && <Text style={styles.visitMeta}>{revisitLabel(visit.revisit)}</Text>}
    </View>
  );
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function revisitLabel(revisit: Visit["revisit"]): string {
  if (revisit === "yes") return "また行きたい";
  if (revisit === "meh") return "うーん";
  return "もういい";
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 20 },
  empty: { flex: 1, padding: 20, justifyContent: "center" },
  emptyText: { fontSize: 14, color: "#6B7280", textAlign: "center" },
  header: { gap: 8 },
  title: { fontSize: 26, fontWeight: "800" },
  meta: { fontSize: 14, color: "#6B7280" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  badgeRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  ratingRow: { gap: 6, marginTop: 8 },
  label: { fontSize: 13, color: "#6B7280", fontWeight: "700" },
  actions: { gap: 10 },
  inlineActions: { flexDirection: "row", gap: 10 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: "800" },
  body: { fontSize: 14, color: "#4B5563", lineHeight: 21 },
  visitRow: { backgroundColor: "#F9FAFB", borderRadius: 12, padding: 14, gap: 6 },
  visitHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  visitDate: { fontSize: 14, color: "#374151", fontWeight: "800" },
  visitMeta: { fontSize: 13, color: "#6B7280" },
  visitMemo: { fontSize: 14, color: "#374151", lineHeight: 20 },
});
