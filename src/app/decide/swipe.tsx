import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { SWIPE_QUEUE_LIMIT } from "@/config/scoring";
import { localSqliteRepository } from "@/data/sqlite";
import { buildSwipeQueue, uniformPick } from "@/domain/decisionEngine";
import type { CandidateFilter, Restaurant, SwipeResult } from "@/domain/models";
import { scoreCandidates } from "@/domain/scoring";
import { useDecisionSessionStore } from "@/state/decisionSessionStore";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";
import { TagChip } from "@/ui/TagChip";

/**
 * スワイプモード (docs/specs/decide-flow.md #モード2-スワイプ)。
 *
 * 条件選択→startSession('swipe', filter)でスコア順の提示キュー化(既定10件、母集合が
 * 少なければ全件)。各カードを「候補にする/今回は違う」で振り分けてrecordSwipe、
 * Undoで直前の1件だけ戻せる。さばき終える(or途中終了)と最終候補へ:
 * 0件=やり直し導線、1件=即確定提示、複数=ルーレット(等確率)か一覧から選ぶ。
 * 進行中の一時状態はdecisionSessionStore(Zustand)、確定はcomplete→decide/resultへ合流。
 */

export default function SwipeScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CandidateFilter>({});
  const [ended, setEnded] = useState(false);

  const sessionId = useDecisionSessionStore((state) => state.sessionId);
  const mode = useDecisionSessionStore((state) => state.mode);
  const queue = useDecisionSessionStore((state) => state.queue);
  const history = useDecisionSessionStore((state) => state.history);
  const start = useDecisionSessionStore((state) => state.start);
  const swipe = useDecisionSessionStore((state) => state.swipe);
  const undo = useDecisionSessionStore((state) => state.undo);
  const reset = useDecisionSessionStore((state) => state.reset);

  const startMutation = useMutation({
    mutationFn: async () => {
      // 候補スナップショットの永続化はRepository側。キュー構築は画面でドメイン純関数を使う。
      const session = await localSqliteRepository.decisions.startSession("swipe", filter);
      const pool = await localSqliteRepository.restaurants.pickCandidates(filter);
      const scored = scoreCandidates(pool, { now: new Date(), selectedTagIds: filter.tagIds });
      return { sessionId: session.id, queue: buildSwipeQueue(scored, SWIPE_QUEUE_LIMIT) };
    },
    onSuccess: (started) => {
      setEnded(false);
      start(started.sessionId, "swipe", filter, started.queue);
    },
  });

  // 振り分けはストアへ即時反映し、DB書き込み(recordSwipe)は後追い。失敗しても
  // セッション内の進行は止めない (docs/patterns/implementation-patterns.md #エラーハンドリング)。
  const recordMutation = useMutation({
    mutationFn: (input: { restaurantId: string; result: SwipeResult }) =>
      localSqliteRepository.decisions.recordSwipe(sessionId!, input.restaurantId, input.result),
  });

  const completeMutation = useMutation({
    mutationFn: async (restaurantId: string) => {
      await localSqliteRepository.decisions.complete(sessionId!, restaurantId);
      return { sessionId: sessionId!, restaurantId };
    },
    onSuccess: (completed) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      reset();
      router.push({
        pathname: "/decide/result",
        params: { sessionId: completed.sessionId, restaurantId: completed.restaurantId },
      });
    },
  });

  const handleSwipe = (result: "kept" | "rejected") => {
    const current = queue[0];
    if (!current) {
      return;
    }
    swipe(result);
    recordMutation.mutate({ restaurantId: current.id, result });
  };

  const handleUndo = () => {
    const last = history[history.length - 1];
    if (!last) {
      return;
    }
    undo();
    setEnded(false);
    recordMutation.mutate({ restaurantId: last.restaurant.id, result: "pending" });
  };

  if (!sessionId || mode !== "swipe") {
    return (
      <CandidateFilterForm
        filter={filter}
        onChangeFilter={setFilter}
        submitLabel="この条件でスワイプ"
        buildCountText={(count) =>
          count > SWIPE_QUEUE_LIMIT
            ? `${count}店のうちスコア上位${SWIPE_QUEUE_LIMIT}店を振り分けます`
            : `${count}店を振り分けます`
        }
        onSubmit={() => startMutation.mutate()}
        submitting={startMutation.isPending}
      />
    );
  }

  const kept = history.filter((entry) => entry.result === "kept").map((entry) => entry.restaurant);

  if (ended || queue.length === 0) {
    return (
      <FinalistsView
        kept={kept}
        canUndo={history.length > 0}
        deciding={completeMutation.isPending}
        onDecide={(restaurantId) => completeMutation.mutate(restaurantId)}
        onRoulette={() => completeMutation.mutate(uniformPick(kept).id)}
        onUndo={handleUndo}
        onRestart={() => {
          setEnded(false);
          reset();
        }}
      />
    );
  }

  const current = queue[0];
  const total = history.length + queue.length;

  return (
    <View style={styles.container}>
      <View style={styles.progressRow}>
        <Text style={styles.progress}>
          {history.length + 1} / {total}枚
        </Text>
        <Text style={styles.keptCount}>候補にした: {kept.length}店</Text>
      </View>

      <RestaurantCard restaurant={current} />

      <View style={styles.actions}>
        <View style={styles.swipeButtons}>
          <View style={styles.swipeButton}>
            <Button
              label="今回は違う"
              variant="secondary"
              onPress={() => handleSwipe("rejected")}
            />
          </View>
          <View style={styles.swipeButton}>
            <Button label="候補にする" onPress={() => handleSwipe("kept")} />
          </View>
        </View>
        <View style={styles.linkRow}>
          {history.length > 0 && (
            <Pressable onPress={handleUndo} hitSlop={8} style={styles.link}>
              <Text style={styles.linkText}>1つ戻す</Text>
            </Pressable>
          )}
          {kept.length > 0 && (
            <Pressable onPress={() => setEnded(true)} hitSlop={8} style={styles.link}>
              <Text style={styles.linkText}>ここまでにして候補を見る</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

/**
 * さばき終えた後の最終候補 (docs/specs/decide-flow.md #モード2 手順4-5, #モード3)。
 * 0件=やり直し、1件=即確定提示、複数=ルーレット(等確率)or一覧からタップで決定。
 */
function FinalistsView({
  kept,
  canUndo,
  deciding,
  onDecide,
  onRoulette,
  onUndo,
  onRestart,
}: {
  kept: Restaurant[];
  canUndo: boolean;
  deciding: boolean;
  onDecide: (restaurantId: string) => void;
  onRoulette: () => void;
  onUndo: () => void;
  onRestart: () => void;
}) {
  if (kept.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.title}>候補が残りませんでした</Text>
        <Text style={styles.body}>条件を変えて、もう一度振り分けてみましょう。</Text>
        <View style={styles.actions}>
          <Button label="条件を選び直す" onPress={onRestart} />
          {canUndo && (
            <Pressable onPress={onUndo} hitSlop={8} style={styles.link}>
              <Text style={styles.linkText}>1つ戻す</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  if (kept.length === 1) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.title}>最終候補はこの1店</Text>
        <RestaurantCard restaurant={kept[0]} />
        <View style={styles.actions}>
          <Button label="ここにする" onPress={() => onDecide(kept[0].id)} disabled={deciding} />
          {canUndo && (
            <Pressable onPress={onUndo} hitSlop={8} style={styles.link}>
              <Text style={styles.linkText}>1つ戻す</Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.listContainer}>
      <Text style={styles.title}>最終候補 {kept.length}店</Text>
      <Button label="ルーレットで決める" onPress={onRoulette} disabled={deciding} />
      <Text style={styles.body}>店名をタップして、そのまま決めることもできます。</Text>
      {kept.map((restaurant) => {
        const meta = [restaurant.genre, restaurant.area, restaurant.priceRange]
          .filter(Boolean)
          .join(" / ");
        return (
          <Pressable
            key={restaurant.id}
            style={[styles.finalistRow, restaurant.hallOfFame && styles.rowHof]}
            disabled={deciding}
            onPress={() => onDecide(restaurant.id)}
          >
            {!!restaurant.thumbnailUrl && (
              <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.finalistThumb} />
            )}
            <View style={styles.finalistBody}>
              <View style={styles.finalistTitleLine}>
                <Text style={styles.finalistName}>{restaurant.name}</Text>
                <StatusIcons restaurant={restaurant} />
              </View>
              {meta.length > 0 && <Text style={styles.finalistMeta}>{meta}</Text>}
              <RatingBadges restaurant={restaurant} size={12} />
            </View>
            <PreviewLink restaurantId={restaurant.id} />
          </Pressable>
        );
      })}
      {canUndo && (
        <Pressable onPress={onUndo} hitSlop={8} style={styles.link}>
          <Text style={styles.linkText}>1つ戻す</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

/** カードのタップで表示専用の店舗プレビューを開く。振り分けは下のボタンで行う。 */
function RestaurantCard({ restaurant }: { restaurant: Restaurant }) {
  const stars = "★".repeat(restaurant.desireLevel) + "☆".repeat(5 - restaurant.desireLevel);
  const meta = [restaurant.genre, restaurant.area, restaurant.nearestStation, restaurant.priceRange]
    .filter(Boolean)
    .join(" / ");

  return (
    <Pressable
      style={[styles.card, restaurant.hallOfFame && styles.rowHof]}
      onPress={() => openPreview(restaurant.id)}
    >
      {restaurant.thumbnailUrl && (
        <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.cardImage} />
      )}
      <View style={styles.cardBody}>
        <Text style={styles.cardStars}>
          行きたい度 {stars}
          {restaurant.favoriteLevel > 0 &&
            `　お気に入り度 ${"★".repeat(restaurant.favoriteLevel)}`}
        </Text>
        <Text style={styles.cardName}>{restaurant.name}</Text>
        {meta.length > 0 && <Text style={styles.cardMeta}>{meta}</Text>}
        {restaurant.tags.length > 0 && (
          <View style={styles.tags}>
            {restaurant.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} size="sm" />
            ))}
          </View>
        )}
      </View>
    </Pressable>
  );
}

function openPreview(restaurantId: string) {
  router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurantId } });
}

/** 行タップの決定と分離した、店舗プレビューを開くアイコンボタン。 */
function PreviewLink({ restaurantId }: { restaurantId: string }) {
  return (
    <Pressable onPress={() => openPreview(restaurantId)} hitSlop={10}>
      <Ionicons name="information-circle-outline" size={22} color="#9CA3AF" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
  emptyContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
  listContainer: { padding: 20, gap: 12, paddingBottom: 32 },
  progressRow: { flexDirection: "row", justifyContent: "space-between" },
  progress: { fontSize: 13, fontWeight: "700", color: "#374151" },
  keptCount: { fontSize: 13, color: "#6B7280" },
  title: { fontSize: 20, fontWeight: "800" },
  body: { fontSize: 13, color: "#6B7280" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  cardImage: { height: 150, width: "100%" },
  cardBody: { padding: 18, gap: 8 },
  cardStars: { fontSize: 12, fontWeight: "700", color: "#B45309" },
  cardName: { fontSize: 24, fontWeight: "800" },
  cardMeta: { fontSize: 13, color: "#6B7280" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  actions: { gap: 10 },
  swipeButtons: { flexDirection: "row", gap: 10 },
  swipeButton: { flex: 1 },
  linkRow: { flexDirection: "row", justifyContent: "center", gap: 24 },
  link: { alignSelf: "center", paddingVertical: 6 },
  linkText: { fontSize: 14, fontWeight: "600", color: "#6B7280" },
  finalistRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  finalistThumb: { width: 48, height: 48, borderRadius: 10, backgroundColor: "#E5E7EB" },
  finalistBody: { flex: 1, gap: 4 },
  finalistTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  finalistName: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  finalistMeta: { fontSize: 12, color: "#6B7280" },
  rowHof: { backgroundColor: "#FEF9C3" },
});
