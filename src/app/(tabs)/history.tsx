import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { memo, useCallback, useEffect } from "react";
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { ViewHistoryEntry } from "@/domain/models";
import { LoadError } from "@/ui/LoadError";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StatusIcons } from "@/ui/RestaurantIndicators";
import { colors, hofSurface, themedStyles } from "@/ui/theme";

/**
 * 閲覧履歴タブ。店舗詳細/プレビューを開いた店を新しい順に最大100件表示する。
 * 行タップで店舗詳細へ戻れる(見返し→決定の導線)。ゴミ箱アイコンで1件削除、
 * ヘッダー右の「すべて削除」で全削除できる。履歴の削除は店舗自体には影響しない。
 */
export default function HistoryScreen() {
  const queryClient = useQueryClient();
  const navigation = useNavigation();

  const { data: entries, isLoading, isError, refetch } = useQuery({
    queryKey: ["viewHistory"],
    queryFn: () => localSqliteRepository.viewHistory.listRecent(),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["viewHistory"] });

  const removeMutation = useMutation({
    mutationFn: (id: string) => localSqliteRepository.viewHistory.remove(id),
    onSuccess: invalidate,
  });
  const removeEntry = removeMutation.mutate;

  const clearMutation = useMutation({
    mutationFn: () => localSqliteRepository.viewHistory.clear(),
    onSuccess: invalidate,
  });
  const clearHistory = clearMutation.mutate;
  const isClearing = clearMutation.isPending;

  const confirmClear = useCallback(() => {
    Alert.alert("閲覧履歴をすべて削除", "閲覧履歴をすべて削除しますか？お店自体は消えません。", [
      { text: "キャンセル", style: "cancel" },
      { text: "すべて削除", style: "destructive", onPress: () => clearHistory() },
    ]);
  }, [clearHistory]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        (entries?.length ?? 0) > 0 ? (
          <Pressable
            onPress={confirmClear}
            hitSlop={10}
            disabled={isClearing}
            style={styles.clearAllButton}
          >
            <Text style={styles.clearAll}>すべて削除</Text>
          </Pressable>
        ) : null,
    });
  }, [navigation, entries?.length, confirmClear, isClearing]);

  // renderItemの参照を固定し、1件削除のたびに全行が作り直されるのを防ぐ。
  const renderItem = useCallback<ListRenderItem<ViewHistoryEntry>>(
    ({ item }) => <HistoryRow entry={item} onRemove={removeEntry} />,
    [removeEntry],
  );

  if (isError && !entries) return <LoadError onRetry={() => void refetch()} />;

  return (
    <View style={styles.container}>
      {!isLoading && (entries?.length ?? 0) === 0 && (
        <Text style={styles.empty}>閲覧履歴はまだありません。</Text>
      )}
      <FlatList
        data={entries ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        renderItem={renderItem}
      />
    </View>
  );
}

/** 履歴の1行。React.memoで包み、他行の削除で再レンダーされないようにする。 */
const HistoryRow = memo(function HistoryRow({
  entry,
  onRemove,
}: {
  entry: ViewHistoryEntry;
  onRemove: (id: string) => void;
}) {
  const restaurant = entry.restaurant;
  const meta = [...restaurant.genres.map((g) => g.name), ...restaurant.areas.map((a) => a.name)]
    .filter(Boolean)
    .join(" / ");

  return (
    <Pressable
      style={[styles.row, restaurant.hallOfFame && styles.rowHof]}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })}
    >
      <RestaurantImage
        uri={restaurant.thumbnailUrl}
        style={styles.thumbnail}
        iconSize={18}
        showLabel={false}
      />
      <View style={styles.rowMain}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {restaurant.name}
          </Text>
          <StatusIcons restaurant={restaurant} />
        </View>
        {meta.length > 0 && <Text style={styles.rowMeta}>{meta}</Text>}
        <Text style={styles.rowViewedAt}>{viewedAtLabel(entry.viewedAt)}</Text>
      </View>
      <Pressable
        onPress={() => onRemove(entry.id)}
        hitSlop={8}
        style={styles.removeButton}
      >
        <Ionicons name="trash-outline" size={18} color={colors.faint} />
      </Pressable>
    </Pressable>
  );
});

function viewedAtLabel(iso: string): string {
  const viewed = new Date(iso);
  const diffMs = Date.now() - viewed.getTime();
  const minutes = Math.floor(diffMs / (1000 * 60));
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前に閲覧`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前に閲覧`;
  const days = Math.floor(hours / 24);
  return `${days}日前に閲覧`;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20 },
    clearAllButton: { marginRight: 16, paddingHorizontal: 4, paddingVertical: 4 },
    clearAll: { fontSize: 14, fontWeight: "600", color: c.danger },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40 },
    list: { gap: 10, paddingBottom: 24 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      padding: 14,
    },
    rowHof: { ...hofSurface(c) },
    thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: c.surfaceAlt },
    rowMain: { gap: 4, flex: 1 },
    rowTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    rowTitle: { fontSize: 16, fontWeight: "600", flexShrink: 1, color: c.ink },
    rowMeta: { fontSize: 13, color: c.sub },
    rowViewedAt: { fontSize: 12, color: c.faint },
    removeButton: { padding: 6 },
  }),
);
