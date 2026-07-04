import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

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
 * 店名・住所・連携元URLは基本情報としてヘッダーにまとめ、タグは付加情報として後方に置く。
 * 主アクション(ここにする/記録)は下部固定バー、管理系(編集/アーカイブ/削除)は
 * タグと誤認しないよう、最下部の「管理」セクションに行ボタンで並べる。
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
    onError: () => {
      Alert.alert("変更に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.delete(id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      router.back();
    },
    onError: () => {
      Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const decideMutation = useMutation({
    mutationFn: async (current: Restaurant) => {
      const session = await localSqliteRepository.decisions.startSession("gacha", {});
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

  const confirmDelete = () =>
    Alert.alert(
      "お店を削除",
      `「${restaurant.name}」を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
      ],
    );

  const meta = [
    restaurant.genre,
    restaurant.area,
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container}>
        {/* 基本情報: 店名・住所・連携元URLをまとめて置く。 */}
        <View style={styles.header}>
          <Text style={styles.title}>{restaurant.name}</Text>
          {!!meta && <Text style={styles.meta}>{meta}</Text>}
          {!!restaurant.address && (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={16} color="#6B7280" />
              <Text style={styles.infoText}>{restaurant.address}</Text>
            </View>
          )}
          {!!restaurant.sourceUrl && (
            <Pressable
              style={styles.infoRow}
              onPress={() => Linking.openURL(restaurant.sourceUrl!)}
              hitSlop={4}
            >
              <Ionicons name="link-outline" size={16} color="#1170C7" />
              <Text style={styles.linkText} numberOfLines={1}>
                {restaurant.sourceUrl}
              </Text>
              <Ionicons name="open-outline" size={14} color="#1170C7" />
            </Pressable>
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
              symbol="heart"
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

        {/* タグは付加情報なので基本情報・評価より後ろに置く。 */}
        {restaurant.tags.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>タグ</Text>
            <View style={styles.tagRow}>
              {restaurant.tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} size="sm" />
              ))}
            </View>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>訪問履歴</Text>
          {(visits?.length ?? 0) === 0 ? (
            <Text style={styles.body}>まだ訪問記録はありません。</Text>
          ) : (
            visits!.map((visit) => <VisitRow key={visit.id} visit={visit} />)
          )}
        </View>

        {/* 管理系アクション。タグと誤認しないよう、行ボタンのリストとして最下部に置く。 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>管理</Text>
          <View style={styles.manageList}>
            <ManageRow
              icon="create-outline"
              label="お店の情報を編集"
              onPress={() =>
                router.push({ pathname: "/restaurant-form", params: { id: restaurant.id } })
              }
            />
            <ManageRow
              icon={restaurant.archived ? "arrow-undo-outline" : "archive-outline"}
              label={restaurant.archived ? "アーカイブから戻す" : "アーカイブする"}
              onPress={() => archiveMutation.mutate()}
              disabled={archiveMutation.isPending}
            />
            <ManageRow
              icon="trash-outline"
              label="このお店を削除"
              color="#DC2626"
              onPress={confirmDelete}
              disabled={deleteMutation.isPending}
              last
            />
          </View>
        </View>
      </ScrollView>

      {/* 主アクションの下部固定バー。スクロール位置に関わらず常に押せる。 */}
      <View style={styles.bottomBar}>
        <View style={styles.bottomButton}>
          <Button
            label="行った記録"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/visit-form" as never,
                params: { restaurantId: restaurant.id },
              })
            }
          />
        </View>
        <View style={styles.bottomButton}>
          <Button
            label="ここにする"
            onPress={() => decideMutation.mutate(restaurant)}
            disabled={decideMutation.isPending}
          />
        </View>
      </View>
    </View>
  );
}

/** 管理セクションの行ボタン。アイコン+ラベル+シェブロンでタップ可能な操作だと分かる形にする。 */
function ManageRow({
  icon,
  label,
  color = "#374151",
  onPress,
  disabled = false,
  last = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  color?: string;
  onPress: () => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.manageRow,
        !last && styles.manageRowBorder,
        pressed && styles.manageRowPressed,
        disabled && styles.manageRowDisabled,
      ]}
      onPress={onPress}
      disabled={disabled}
    >
      <Ionicons name={icon} size={20} color={color} />
      <Text style={[styles.manageLabel, { color }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
    </Pressable>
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
  screen: { flex: 1, backgroundColor: "#FFFFFF" },
  container: { padding: 20, gap: 20, paddingBottom: 24 },
  empty: { flex: 1, padding: 20, justifyContent: "center" },
  emptyText: { fontSize: 14, color: "#6B7280", textAlign: "center" },
  header: { gap: 8 },
  title: { fontSize: 26, fontWeight: "800" },
  meta: { fontSize: 14, color: "#6B7280" },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  infoText: { fontSize: 14, color: "#374151", flexShrink: 1 },
  linkText: { fontSize: 14, color: "#1170C7", flexShrink: 1 },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badgeRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  ratingRow: { gap: 6, marginTop: 8 },
  label: { fontSize: 13, color: "#6B7280", fontWeight: "700" },
  section: { gap: 10 },
  sectionTitle: { fontSize: 18, fontWeight: "800" },
  body: { fontSize: 14, color: "#4B5563", lineHeight: 21 },
  manageList: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
  },
  manageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  manageRowBorder: { borderBottomWidth: 1, borderBottomColor: "#F3F4F6" },
  manageRowPressed: { backgroundColor: "#F9FAFB" },
  manageRowDisabled: { opacity: 0.5 },
  manageLabel: { flex: 1, fontSize: 15, fontWeight: "600" },
  visitRow: { backgroundColor: "#F9FAFB", borderRadius: 12, padding: 14, gap: 6 },
  visitHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  visitDate: { fontSize: 14, color: "#374151", fontWeight: "800" },
  visitMeta: { fontSize: 13, color: "#6B7280" },
  visitMemo: { fontSize: 14, color: "#374151", lineHeight: 20 },
  bottomBar: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    paddingBottom: 20,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
  },
  bottomButton: { flex: 1 },
});
