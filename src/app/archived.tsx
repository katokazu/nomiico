import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { normalizeSearchText } from "@/domain/searchText";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { LoadError } from "@/ui/LoadError";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { cardSurface, colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { Skeleton } from "@/ui/Skeleton";

/**
 * アーカイブしたお店 (docs/specs/save-and-browse.md B8)。
 * 誤って隠した店を、閲覧履歴に残っていなくても戻せるよう、全リストの分を出す。
 */
export default function ArchivedScreen() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", "archived"],
    queryFn: () => localSqliteRepository.restaurants.listArchived(),
  });
  const found = useMemo(() => {
    const key = normalizeSearchText(query);
    if (!key) return data ?? [];
    return (data ?? []).filter((item) =>
      [
        item.name,
        item.address,
        item.memo,
        ...[...item.genres, ...item.areas, ...item.tags].map((label) => label.name),
      ].some((text) => normalizeSearchText(text).includes(key)),
    );
  }, [data, query]);

  const restoreMutation = useSingleMutation<boolean, Restaurant>({
    mutationFn: async (restaurant) => {
      await localSqliteRepository.restaurants.setArchived(restaurant.id, false);
      return localSqliteRepository.restaurants.isInActiveList(restaurant.id);
    },
    onSuccess: (inActiveList, restaurant) => {
      refreshRestaurantQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["visits"] });
      void queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      // 戻しても、いまのリストに入っていない店は一覧に出ない。どこにあるかを伝える。
      const where =
        restaurant.lists.length > 0
          ? restaurant.lists.map((list) => `「${list.name}」`).join("")
          : "「すべて」";
      showToast(
        !inActiveList
          ? `「${restaurant.name}」を戻しました。リストを${where}に切り替えると見られます`
          : `「${restaurant.name}」を戻しました`,
      );
    },
    onError: () => showToast("戻せませんでした。もう一度お試しください"),
  });

  return (
    <View style={styles.screen}>
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.faint} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="アーカイブから探す（全リスト）"
          placeholderTextColor={colors.faint}
          accessibilityLabel="アーカイブしたお店を検索"
          autoCorrect={false}
        />
      </View>
      <FlatList
        data={found}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              style={styles.main}
              onPress={() =>
                router.push({ pathname: "/restaurant/[id]", params: { id: item.id } })
              }
              accessibilityRole="button"
            >
              <RestaurantCover
                restaurant={item}
                style={styles.thumbnail}
                iconSize={16}
                showLabel={false}
              />
              <View style={styles.text}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {[
                    ...item.areas.map((area) => area.name),
                    ...item.lists.map((list) => `「${list.name}」`),
                  ].join(" / ") || item.address || "リストには入っていません"}
                </Text>
              </View>
            </Pressable>
            <Pressable
              style={styles.restore}
              onPress={() => restoreMutation.mutate(item)}
              disabled={restoreMutation.isPending}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}を元に戻す`}
            >
              <Text style={styles.restoreLabel}>元に戻す</Text>
            </Pressable>
          </View>
        )}
        ListEmptyComponent={
          isError ? (
            <LoadError onRetry={() => void refetch()} />
          ) : isLoading ? (
            <Skeleton kind="row" />
          ) : (
            <Text style={styles.empty}>
              {query.trim() ? "見つかりませんでした。" : "アーカイブしたお店はありません。お店の詳細の「アーカイブする」で、候補から外してここに残せます。"}
            </Text>
          )
        }
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      margin: 20,
      marginBottom: 0,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    input: { flex: 1, padding: 0, fontSize: 15, color: c.ink },
    list: { padding: 20, gap: 10 },
    row: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: 12,
    },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
    thumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.surfaceAlt },
    text: { flex: 1, gap: 3 },
    name: { fontSize: 15, fontWeight: "700", color: c.ink },
    meta: { fontSize: 12, color: c.sub },
    restore: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: radii.sm,
      backgroundColor: c.primarySoft,
    },
    restoreLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40 },
  }),
);
