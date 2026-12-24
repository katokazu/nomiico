import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { memo, useCallback, useEffect, useRef, useState } from "react";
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
import { DecisionHistory } from "@/ui/DecisionHistory";
import { Button } from "@/ui/Button";
import { relativeDateTime } from "@/ui/dateLabels";
import { Skeleton } from "@/ui/Skeleton";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";
import { LoadError } from "@/ui/LoadError";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { StatusIcons } from "@/ui/RestaurantIndicators";
import { SegmentedControl } from "@/ui/SegmentedControl";
import { colors, hofSurface, themedStyles } from "@/ui/theme";

const VIEWS = [
  { value: "views", label: "閲覧履歴" },
  { value: "decisions", label: "決定履歴" },
] as const;

/** 履歴タブ。見た店と、決めた店を切り替える。 */
export default function HistoryScreen() {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("views");
  return (
    <View style={styles.screen}>
      <View style={styles.switch}>
        <SegmentedControl options={VIEWS} value={view} onChange={setView} />
      </View>
      {view === "views" ? <ViewHistory /> : <DecisionHistory />}
    </View>
  );
}

/**
 * 閲覧履歴。店舗詳細/プレビューを開いた店を新しい順に最大100件表示する。
 * 行タップで店舗詳細へ戻れる(見返し→決定の導線)。ゴミ箱アイコンで1件削除、
 * ヘッダー右の「すべて削除」で全削除できる。履歴の削除は店舗自体には影響しない。
 */
function ViewHistory() {
  const queryClient = useQueryClient();
  const navigation = useNavigation();

  const { data: entries, isLoading, isError, refetch } = useQuery({
    queryKey: ["viewHistory"],
    queryFn: () => localSqliteRepository.viewHistory.listRecent(),
  });

  const listRef = useRef<FlatList<ViewHistoryEntry>>(null);
  useScrollToTopOnTabPress((animated) =>
    listRef.current?.scrollToOffset({ offset: 0, animated }),
  );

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
    return () => navigation.setOptions({ headerRight: undefined });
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
        <View style={styles.emptyBox}>
          <Text style={styles.empty}>
            閲覧履歴はまだありません。お店を開くと、ここから見返せます。
          </Text>
          <Button
            label="保存したお店を見る"
            variant="secondary"
            onPress={() => router.navigate("/saved")}
          />
        </View>
      )}
      {isLoading && <Skeleton kind="row" />}
      <FlatList
        ref={listRef}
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
      <RestaurantCover
        restaurant={restaurant}
        style={styles.thumbnail}
        iconSize={18}
        showLabel={false}
      />
      <View style={styles.rowMain}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={3}>
            {restaurant.name}
          </Text>
          <StatusIcons restaurant={restaurant} />
        </View>
        {meta.length > 0 && <Text style={styles.rowMeta}>{meta}</Text>}
        <Text style={styles.rowViewedAt}>{relativeDateTime(entry.viewedAt)} に閲覧</Text>
      </View>
      <Pressable
        onPress={() => onRemove(entry.id)}
        style={styles.removeButton}
        accessibilityRole="button"
        accessibilityLabel={`${restaurant.name}を履歴から消す`}
      >
        <Ionicons name="trash-outline" size={18} color={colors.faint} />
      </Pressable>
    </Pressable>
  );
});

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    switch: { paddingHorizontal: 20, paddingTop: 8 },
    container: { flex: 1, padding: 20 },
    clearAllButton: { marginRight: 16, paddingHorizontal: 4, paddingVertical: 4 },
    clearAll: { fontSize: 14, fontWeight: "600", color: c.danger },
    emptyBox: { gap: 16 },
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
