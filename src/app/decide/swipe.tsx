import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";

import { SWIPE_QUEUE_LIMIT } from "@/config/scoring";
import { localSqliteRepository } from "@/data/sqlite";
import { buildSwipeQueue, uniformPick } from "@/domain/decisionEngine";
import type { CandidateFilter, Restaurant, SwipeResult } from "@/domain/models";
import { scoreCandidates } from "@/domain/scoring";
import { useDecisionSessionStore } from "@/state/decisionSessionStore";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingBadges, RatingSummaryRows, StatusIcons } from "@/ui/RestaurantIndicators";
import { TagChip } from "@/ui/TagChip";

/**
 * スワイプモード (docs/specs/decide-flow.md #モード2-スワイプ)。
 *
 * 条件選択→startSession('swipe', filter)でスコア順の提示キュー化(既定10件、母集合が
 * 少なければ全件)。各カードは左右フリック(右=候補にする/左=今回は違う)または
 * 下のボタンで振り分けてrecordSwipe、Undoで直前の1件だけ戻せる。
 * さばき終える(or途中終了)と最終候補へ:
 * 0件=やり直し導線、1件=即確定提示、複数=ルーレット(等確率)か一覧から選ぶ。
 * 進行中の一時状態はdecisionSessionStore(Zustand)、確定はcomplete→decide/resultへ合流。
 */

export default function SwipeScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CandidateFilter>({});
  const [ended, setEnded] = useState(false);
  const [roulettePick, setRoulettePick] = useState<Restaurant | null>(null);
  const [rouletteSpinning, setRouletteSpinning] = useState(false);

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
      const session = await localSqliteRepository.decisions.startSession("swipe", filter, {
        candidateLimit: SWIPE_QUEUE_LIMIT,
      });
      const pool = await localSqliteRepository.restaurants.pickCandidates(filter, {
        limit: SWIPE_QUEUE_LIMIT,
        orderBy: "decisionPrefilter",
      });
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
    onError: () => {
      setRouletteSpinning(false);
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

  // 途中でやめて条件選択からやり直す。セッションはcancelledとして残す(みんなでのrestartと同じ)。
  const handleRestart = () => {
    if (sessionId) {
      localSqliteRepository.decisions.cancel(sessionId).catch(() => {});
    }
    setEnded(false);
    setRoulettePick(null);
    setRouletteSpinning(false);
    reset();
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

  if (rouletteSpinning && roulettePick) {
    return (
      <RouletteSpinner
        candidates={kept}
        onDone={() => completeMutation.mutate(roulettePick.id)}
      />
    );
  }

  if (ended || queue.length === 0) {
    return (
      <FinalistsView
        kept={kept}
        canUndo={history.length > 0}
        deciding={completeMutation.isPending}
        onDecide={(restaurantId) => completeMutation.mutate(restaurantId)}
        onRoulette={() => {
          const pick = uniformPick(kept);
          setRoulettePick(pick);
          setRouletteSpinning(kept.length > 1);
          if (kept.length <= 1) {
            completeMutation.mutate(pick.id);
          }
        }}
        onUndo={handleUndo}
        onRestart={handleRestart}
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

      <SwipeDeck current={current} next={queue[1]} onSwipe={handleSwipe} />

      <View style={styles.actions}>
        <Text style={styles.swipeHint}>カードを左右にフリックしても振り分けられます</Text>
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
          <Pressable onPress={handleRestart} hitSlop={8} style={styles.link}>
            <Text style={styles.linkText}>中断してやり直す</Text>
          </Pressable>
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
        const meta = [
          ...restaurant.genres.map((g) => g.name),
          ...restaurant.areas.map((a) => a.name),
          restaurant.priceRange,
        ]
          .filter(Boolean)
          .join(" / ");
        return (
          <Pressable
            key={restaurant.id}
            style={[styles.finalistRow, restaurant.hallOfFame && styles.rowHof]}
            disabled={deciding}
            onPress={() => onDecide(restaurant.id)}
          >
            <RestaurantImage
              uri={restaurant.thumbnailUrl}
              style={styles.finalistThumb}
              iconSize={18}
              showLabel={false}
            />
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

/** 左右フリックの確定しきい値(px)。これ未満でも速いフリング(velocity)なら確定する。 */
const SWIPE_DISTANCE_THRESHOLD = 110;
const SWIPE_VELOCITY_THRESHOLD = 800;
const ROULETTE_START_DELAY_MS = 60;
const ROULETTE_DECELERATION = 1.18;
const ROULETTE_END_DELAY_MS = 360;

/**
 * スワイプ後の最終候補ルーレット演出。ガチャ同様に候補カードを高速で切り替え、
 * 徐々に減速してから確定処理へ進める。結果自体は演出前に確定済み。
 */
function RouletteSpinner({
  candidates,
  onDone,
}: {
  candidates: Restaurant[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let delay = ROULETTE_START_DELAY_MS;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      if (cancelled) {
        return;
      }
      delay = delay * ROULETTE_DECELERATION;
      if (delay >= ROULETTE_END_DELAY_MS) {
        onDone();
        return;
      }
      setIndex((current) => (current + 1) % candidates.length);
      timer = setTimeout(tick, delay);
    };

    timer = setTimeout(tick, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // 演出はマウント時に1回だけ回す(ルーレット中しか描画されないため毎回再マウントされる)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const restaurant = candidates[index % candidates.length];

  return (
    <View style={styles.rouletteContainer}>
      <Text style={styles.rouletteTitle}>ルーレット中…</Text>
      <View style={[styles.rouletteCard, restaurant.hallOfFame && styles.rowHof]}>
        <RestaurantImage
          uri={restaurant.thumbnailUrl}
          style={styles.rouletteImage}
          iconSize={44}
        />
        <View style={styles.rouletteBody}>
          <Text style={styles.rouletteName} numberOfLines={1}>
            {restaurant.name}
          </Text>
          {restaurant.genres.length > 0 && (
            <Text style={styles.rouletteGenre}>{restaurant.genres[0].name}</Text>
          )}
        </View>
      </View>
      <Text style={styles.rouletteHint}>{candidates.length}店から選んでいます</Text>
    </View>
  );
}

/**
 * マッチングアプリ風のカード山。最前面の1枚だけ左右フリックで振り分けられ、
 * 次のカードを背後に薄く見せる。タップは店舗プレビュー(振り分けはフリックかボタン)。
 */
function SwipeDeck({
  current,
  next,
  onSwipe,
}: {
  current: Restaurant;
  next?: Restaurant;
  onSwipe: (result: "kept" | "rejected") => void;
}) {
  return (
    <View style={styles.deck}>
      {next && (
        <View style={[styles.deckBehind]} pointerEvents="none">
          <SwipeCardContent restaurant={next} />
        </View>
      )}
      <SwipeableCard key={current.id} restaurant={current} onSwipe={onSwipe} />
    </View>
  );
}

function SwipeableCard({
  restaurant,
  onSwipe,
}: {
  restaurant: Restaurant;
  onSwipe: (result: "kept" | "rejected") => void;
}) {
  const { width } = useWindowDimensions();
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);

  const pan = Gesture.Pan()
    .onUpdate((event) => {
      translateX.value = event.translationX;
      translateY.value = event.translationY;
    })
    .onEnd((event) => {
      const keep =
        event.translationX > SWIPE_DISTANCE_THRESHOLD ||
        event.velocityX > SWIPE_VELOCITY_THRESHOLD;
      const reject =
        event.translationX < -SWIPE_DISTANCE_THRESHOLD ||
        event.velocityX < -SWIPE_VELOCITY_THRESHOLD;
      if (keep || reject) {
        // 画面外へ飛ばし切ってから振り分けを確定する(次のカードはkey切替でリセット)。
        translateX.value = withTiming(
          (keep ? 1 : -1) * width * 1.4,
          { duration: 180 },
          () => runOnJS(onSwipe)(keep ? "kept" : "rejected"),
        );
      } else {
        translateX.value = withSpring(0);
        translateY.value = withSpring(0);
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { rotate: `${(translateX.value / width) * 14}deg` },
    ],
  }));
  const keepBadgeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(translateX.value / SWIPE_DISTANCE_THRESHOLD, 0), 1),
  }));
  const rejectBadgeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(-translateX.value / SWIPE_DISTANCE_THRESHOLD, 0), 1),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.deckTop, cardStyle]}>
        <Pressable style={styles.flex} onPress={() => openPreview(restaurant.id)}>
          <SwipeCardContent restaurant={restaurant} />
        </Pressable>
        <Animated.View style={[styles.swipeBadge, styles.swipeBadgeKeep, keepBadgeStyle]}>
          <Text style={[styles.swipeBadgeLabel, { color: colors.success }]}>候補にする</Text>
        </Animated.View>
        <Animated.View style={[styles.swipeBadge, styles.swipeBadgeReject, rejectBadgeStyle]}>
          <Text style={[styles.swipeBadgeLabel, { color: colors.danger }]}>今回は違う</Text>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** 縦長カードの中身。写真が残り高さいっぱいに広がるマッチングアプリ風レイアウト。 */
function SwipeCardContent({ restaurant }: { restaurant: Restaurant }) {
  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    restaurant.priceRange,
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <View style={[styles.tallCard, restaurant.hallOfFame && styles.rowHof]}>
      <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.tallCardImage} iconSize={56} />
      <View style={styles.cardBody}>
        <RatingSummaryRows restaurant={restaurant} />
        <View style={styles.cardTitleLine}>
          <Text style={styles.cardName}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} size={18} />
        </View>
        {meta.length > 0 && <Text style={styles.cardMeta}>{meta}</Text>}
        {restaurant.tags.length > 0 && (
          <View style={styles.tags}>
            {restaurant.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} size="sm" />
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

/** カードのタップで表示専用の店舗プレビューを開く。振り分けは下のボタンで行う。 */
function RestaurantCard({ restaurant }: { restaurant: Restaurant }) {
  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    restaurant.priceRange,
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <Pressable
      style={[styles.card, restaurant.hallOfFame && styles.rowHof]}
      onPress={() => openPreview(restaurant.id)}
    >
      <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.cardImage} iconSize={44} />
      <View style={styles.cardBody}>
        <RatingSummaryRows restaurant={restaurant} />
        <View style={styles.cardTitleLine}>
          <Text style={styles.cardName}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} size={18} />
        </View>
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
      <Ionicons name="information-circle-outline" size={22} color={colors.faint} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    flex: { flex: 1 },
    container: { flex: 1, padding: 20, gap: 14 },
    emptyContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    deck: { flex: 1 },
    deckTop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    deckBehind: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      transform: [{ scale: 0.96 }],
      opacity: 0.6,
    },
    tallCard: {
      flex: 1,
      backgroundColor: c.surface,
      borderRadius: 20,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    tallCardImage: { flex: 1, width: "100%" },
    swipeBadge: {
      position: "absolute",
      top: 24,
      borderWidth: 3,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 6,
      backgroundColor: "rgba(255,255,255,0.9)",
    },
    swipeBadgeKeep: {
      left: 20,
      borderColor: c.success,
      transform: [{ rotate: "-12deg" }],
    },
    swipeBadgeReject: {
      right: 20,
      borderColor: c.danger,
      transform: [{ rotate: "12deg" }],
    },
    swipeBadgeLabel: { fontSize: 18, fontWeight: "800" },
    swipeHint: { fontSize: 12, color: c.faint, textAlign: "center" },
    listContainer: { padding: 20, gap: 12, paddingBottom: 32 },
    progressRow: { flexDirection: "row", justifyContent: "space-between" },
    progress: { fontSize: 13, fontWeight: "700", color: c.body },
    keptCount: { fontSize: 13, color: c.sub },
    title: { fontSize: 20, fontWeight: "800", color: c.ink },
    body: { fontSize: 13, color: c.sub },
    card: {
      backgroundColor: c.surface,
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
    cardTitleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardName: { fontSize: 24, fontWeight: "800", flexShrink: 1, color: c.ink },
    cardMeta: { fontSize: 13, color: c.sub },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
    actions: { gap: 10 },
    swipeButtons: { flexDirection: "row", gap: 10 },
    swipeButton: { flex: 1 },
    linkRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 24 },
    link: { alignSelf: "center", paddingVertical: 6 },
    linkText: { fontSize: 14, fontWeight: "600", color: c.sub },
    finalistRow: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 14,
      paddingVertical: 14,
      paddingHorizontal: 16,
    },
    finalistThumb: { width: 48, height: 48, borderRadius: 10, backgroundColor: c.surfaceAlt },
    finalistBody: { flex: 1, gap: 4 },
    finalistTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    finalistName: { fontSize: 16, fontWeight: "700", flexShrink: 1, color: c.ink },
    finalistMeta: { fontSize: 12, color: c.sub },
    rowHof: { ...hofSurface(c) },
    rouletteContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    rouletteTitle: { fontSize: 22, fontWeight: "800", textAlign: "center", color: c.ink },
    rouletteCard: {
      backgroundColor: c.surface,
      borderRadius: 20,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    rouletteImage: { height: 150, width: "100%" },
    rouletteBody: { padding: 18, gap: 4, alignItems: "center" },
    rouletteName: { fontSize: 22, fontWeight: "800", color: c.ink },
    rouletteGenre: { fontSize: 13, color: c.sub },
    rouletteHint: { fontSize: 13, color: c.faint, textAlign: "center" },
  }),
);
