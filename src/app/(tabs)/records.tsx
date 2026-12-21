import { Ionicons } from "@expo/vector-icons";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, Visit } from "@/domain/models";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";

/**
 * 記録タブ「思い出」(docs/specs/home-and-decision-ux.md #記録タブ思い出)。
 * 訪問を月別タイムラインで表示する。星評価のみの記録でも成立し、任意のメモはカード上で読む。
 * 行った日の昇順/降順を切り替えられる。ヘッダの「…」からまとめて削除の選択モードに入る。
 * 記録は「もっと見る」で1ページずつ継ぎ足す。
 */

/** タイムラインの1ページあたりの訪問件数。スクロール終端と「もっと見る」で継ぎ足す。 */
const TIMELINE_PAGE_SIZE = 50;

export default function RecordsScreen() {
  const queryClient = useQueryClient();
  const navigation = useNavigation();
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  // まとめて削除の選択モード。ヘッダの「…」メニューから入る。
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const listRef = useRef<FlatList<TimelineRow>>(null);

  // タイムラインはページングで読む。記録が増えても初期表示は1ページぶんで済む。
  // 並び順はDB側で切り替えるためqueryKeyにdirectionを含める(切替でページを引き直す)。
  const {
    data,
    isLoading,
    isError,
    isFetching,
    isPlaceholderData,
    isFetchNextPageError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["visits", "timeline", direction],
    queryFn: ({ pageParam }) => loadVisitsPage(direction, pageParam),
    initialPageParam: 0,
    // 次ページの有無はloadVisitsPageが実データで判定済み。offsetは「表示した件数」
    // の合計にする(先読み分を数えるとページが1件ずつ飛ぶ)。
    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore
        ? allPages.reduce((total, page) => total + page.items.length, 0)
        : undefined,
    // 並び替えは別クエリになるため、そのままだと切替の一瞬リストが空になる。
    // 旧データを残したまま差し替えて、以前のJS側反転と同じ「即座に切り替わる」感触を保つ。
    placeholderData: keepPreviousData,
  });

  const visits = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data]);
  const rows = useMemo(() => buildTimelineRows(visits), [visits]);

  // 差し替え待ちの旧データを表示している間に継ぎ足すと、新しい並びに
  // 旧い並びのoffsetで足してしまうので待つ。
  const canLoadMore = hasNextPage && !isFetchingNextPage && !isPlaceholderData;

  // スクロール終端からの自動読み込み。失敗したあとは自動で叩き直さず、
  // フッターの再試行を押してもらう(黙って失敗し続けるのを避ける)。
  const loadMoreOnScroll = useCallback(() => {
    if (canLoadMore && !isFetchNextPageError) {
      fetchNextPage();
    }
  }, [canLoadMore, isFetchNextPageError, fetchNextPage]);

  // フッターからの明示操作。エラー後の再試行はこちらだけが通す。
  const loadMoreFromFooter = useCallback(() => {
    if (canLoadMore) {
      fetchNextPage();
    }
  }, [canLoadMore, fetchNextPage]);

  const exitBulk = () => {
    setBulkMode(false);
    setSelectedIds(new Set());
  };

  // 並び替えるとタイムラインは先頭ページから読み直しになる。
  // - スクロール位置は逆順になると意味を失う(下の方を見ていると無関係な場所に残る)ので先頭へ戻す。
  // - 選択だけ残ると、画面外の見えない記録を数に含んだまま削除することになるので解除する。
  const toggleDirection = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setDirection((prev) => (prev === "desc" ? "asc" : "desc"));
    setSelectedIds(new Set());
  }, []);
  // 行に渡すコールバックは参照を固定する(VisitCardのReact.memoを効かせるため)。
  const toggleSelect = useCallback(
    (id: string) =>
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      }),
    [],
  );

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerActions}>
          {/* 振り返りダッシュボードの入口 (docs/specs/stats-dashboard.md #UXフロー)。 */}
          <Pressable
            onPress={() => router.push("/stats" as never)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="振り返り"
          >
            <Ionicons name="stats-chart-outline" size={21} color={colors.body} />
          </Pressable>
          <HeaderMenuButton
            items={[
              {
                icon: "trash-outline",
                label: "まとめて削除",
                color: colors.danger,
                onPress: () => {
                  setBulkMode(true);
                  setSelectedIds(new Set());
                },
              },
            ]}
          />
        </View>
      ),
    });
  }, [navigation]);

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      // deleteVisitは1件につき削除+訪問集計の再計算で複数文になる。まとめて1コミットにする。
      await localSqliteRepository.transaction(async () => {
        for (const id of ids) {
          await localSqliteRepository.visits.deleteVisit(id);
        }
      });
    },
    onSuccess: () => {
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 決定セッションに紐づく記録を消すと、ホームの記録うながしが再び対象になる。
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      exitBulk();
    },
    onError: () => {
      Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const renderItem = useCallback<ListRenderItem<TimelineRow>>(
    ({ item }) =>
      item.type === "month" ? (
        <Text style={styles.month}>{item.label}</Text>
      ) : (
        <VisitCard
          visit={item.visit}
          restaurant={item.restaurant}
          selectionMode={bulkMode}
          selected={selectedIds.has(item.visit.id)}
          onToggleSelect={toggleSelect}
        />
      ),
    [bulkMode, selectedIds, toggleSelect],
  );

  const confirmBulkDelete = () => {
    if (selectedIds.size === 0) {
      return;
    }
    Alert.alert(
      "まとめて削除",
      `選択した${selectedIds.size}件の記録を削除しますか？元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        {
          text: "削除",
          style: "destructive",
          onPress: () => bulkDeleteMutation.mutate([...selectedIds]),
        },
      ],
    );
  };

  // 1件も読めていない状態での失敗。空状態より先に判定しないと、記録があるのに
  // 「記録はまだありません」と嘘をつき、保存導線へ誘導してしまう。
  if (!isLoading && isError && visits.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyTitle}>記録を読み込めませんでした</Text>
        <Text style={styles.empty}>
          記録は端末に残っています。通信は使わないので、もう一度お試しください。
        </Text>
        {/* エラー状態のままなので、押しっぱなしに見えないよう再取得中は無効化する。 */}
        <Button label="再試行" onPress={() => refetch()} disabled={isFetching} />
      </View>
    );
  }

  if (!isLoading && visits.length === 0) {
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
      <View style={styles.toolbar}>
        {bulkMode ? (
          <View style={styles.bulkHint}>
            <Ionicons name="trash-outline" size={15} color={colors.danger} />
            <Text style={styles.bulkHintText}>削除する記録を選択</Text>
          </View>
        ) : (
          <View />
        )}
        <Pressable style={styles.sortButton} onPress={toggleDirection} hitSlop={4}>
          <Ionicons
            name={direction === "asc" ? "arrow-up" : "arrow-down"}
            size={13}
            color={colors.primaryDark}
          />
          <Text style={styles.sortButtonLabel}>
            行った日{direction === "asc" ? "が古い順" : "が新しい順"}
          </Text>
        </Pressable>
      </View>
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.list}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        renderItem={renderItem}
        // 終端に近づいたら自動で継ぎ足す。取りこぼしたときのために明示の導線も出す。
        onEndReached={loadMoreOnScroll}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          <TimelineFooter
            hasMore={hasNextPage}
            loading={isFetchingNextPage}
            failed={isFetchNextPageError}
            onPress={loadMoreFromFooter}
          />
        }
      />
      {bulkMode && (
        <View style={styles.bulkBar}>
          <View style={styles.bulkButton}>
            <Button label="やめる" variant="secondary" onPress={exitBulk} />
          </View>
          <View style={styles.bulkButton}>
            <Button
              label={`削除する (${selectedIds.size})`}
              onPress={confirmBulkDelete}
              disabled={selectedIds.size === 0 || bulkDeleteMutation.isPending}
            />
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * タイムライン末尾の継ぎ足し導線。読み込み中はスピナー、失敗したら再試行、
 * 続きがあれば「もっと見る」、すべて読み終えたら何も出さない
 * (終端であることは見出しの途切れで分かる)。
 */
function TimelineFooter({
  hasMore,
  loading,
  failed,
  onPress,
}: {
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onPress: () => void;
}) {
  if (loading) {
    return (
      <View style={styles.footer}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  // 失敗を黙って「もっと見る」に戻すと、押しても何も起きないように見える。
  if (failed) {
    return (
      <View style={styles.footer}>
        <Text style={styles.footerError}>続きを読み込めませんでした</Text>
        <Pressable style={styles.footerButton} onPress={onPress} hitSlop={4}>
          <Ionicons name="refresh" size={14} color={colors.primaryDark} />
          <Text style={styles.footerLabel}>再試行</Text>
        </Pressable>
      </View>
    );
  }
  if (!hasMore) {
    return null;
  }
  return (
    <Pressable style={[styles.footer, styles.footerButton]} onPress={onPress} hitSlop={4}>
      <Text style={styles.footerLabel}>もっと見る</Text>
      <Ionicons name="chevron-down" size={14} color={colors.primaryDark} />
    </Pressable>
  );
}

interface VisitWithRestaurant {
  visit: Visit;
  restaurant: Restaurant | null;
}

/** タイムラインの1ページ。hasMoreは実際に次の記録が存在するかどうか。 */
interface TimelinePage {
  items: VisitWithRestaurant[];
  hasMore: boolean;
}

type TimelineRow =
  | { type: "month"; key: string; label: string }
  | { type: "visit"; key: string; visit: Visit; restaurant: Restaurant | null };

/**
 * タイムラインの1ページを読む。思い出の蓄積がこの画面の価値なので件数で打ち切らず、
 * 「もっと見る」で継ぎ足していく。並び順はDB側で決める(ページ内反転では通し順が壊れるため)。
 *
 * 次ページの有無はlistRecentPageが実データで判定する(終端での「もっと見る」の空振り防止)。
 */
async function loadVisitsPage(
  direction: "asc" | "desc",
  offset: number,
): Promise<TimelinePage> {
  const { visits, hasMore } = await localSqliteRepository.visits.listRecentPage({
    limit: TIMELINE_PAGE_SIZE,
    offset,
    direction,
  });

  const restaurantIds = [...new Set(visits.map((visit) => visit.restaurantId))];
  // 店舗はまとめて1回で引く。findByIdを店舗ごとに呼ぶと1件あたり4クエリ出てN+1になる。
  const restaurants = await localSqliteRepository.restaurants.findByIds(restaurantIds);
  const restaurantById = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
  return {
    items: visits.map((visit) => ({
      visit,
      restaurant: restaurantById.get(visit.restaurantId) ?? null,
    })),
    hasMore,
  };
}

/**
 * 並び済みの訪問へ月見出し行を差し込む。読み込み済みページを連結した列に対して
 * 適用するため、ページ境界が月の途中でも見出しは重複しない。
 */
function buildTimelineRows(items: VisitWithRestaurant[]): TimelineRow[] {
  const rows: TimelineRow[] = [];
  let currentMonth = "";
  for (const { visit, restaurant } of items) {
    const monthKey = monthLabel(visit.visitedAt);
    if (monthKey !== currentMonth) {
      currentMonth = monthKey;
      rows.push({ type: "month", key: `month-${monthKey}`, label: monthKey });
    }
    rows.push({ type: "visit", key: visit.id, visit, restaurant });
  }
  return rows;
}

/**
 * タップでその記録の編集画面(visit-form)へ。店舗詳細へは飛ばさない。選択モードでは選択切替。
 * タイムラインの1行なのでReact.memoで包み、選択の切替で全行が再レンダーされるのを防ぐ。
 */
const VisitCard = memo(function VisitCard({
  visit,
  restaurant,
  selectionMode,
  selected,
  onToggleSelect,
}: {
  visit: Visit;
  restaurant: Restaurant | null;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: (id: string) => void;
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
          ? onToggleSelect(visit.id)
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
          <Text style={styles.date}>{dateLabel(visit.visitedAt)}</Text>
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

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, paddingHorizontal: 20 },
    // HeaderMenuButton自身が右marginを持つため、ここでは間隔だけ空ける。
    headerActions: { flexDirection: "row", alignItems: "center", gap: 16 },
    emptyContainer: { flex: 1, padding: 20, justifyContent: "center", gap: 14 },
    emptyTitle: { fontSize: 20, fontWeight: "800", textAlign: "center", color: c.ink },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", lineHeight: 21 },
    toolbar: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: 14,
    },
    bulkHint: { flexDirection: "row", alignItems: "center", gap: 6 },
    bulkHintText: { fontSize: 13, fontWeight: "700", color: c.body },
    sortButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    sortButtonLabel: { fontSize: 12, fontWeight: "700", color: c.primaryDark },
    list: { gap: 10, paddingVertical: 14 },
    month: { fontSize: 13, color: c.sub, fontWeight: "800", marginTop: 8 },
    footer: { alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14 },
    footerError: { fontSize: 13, color: c.sub },
    footerButton: {
      flexDirection: "row",
      gap: 4,
      alignSelf: "center",
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    footerLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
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
    bulkBar: {
      flexDirection: "row",
      gap: 10,
      paddingVertical: 10,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    bulkButton: { flex: 1 },
  }),
);
