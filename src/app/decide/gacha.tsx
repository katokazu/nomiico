import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import { rerollPick, weightedRandomPick } from "@/domain/decisionEngine";
import type { CandidateFilter } from "@/domain/models";
import { buildSuggestionReasons, scoreCandidates, type ScoredRestaurant } from "@/domain/scoring";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { RatingSummaryRows } from "@/ui/RestaurantIndicators";
import { TagChip } from "@/ui/TagChip";

/**
 * ガチャモード (docs/specs/decide-flow.md #モード1-ガチャ)。
 *
 * 条件(すべて任意)で母集合を絞り、「この条件で回す」でセッション開始+スコア重み付き抽選。
 * 「もう一回」は同一セッションのままrerollPick(直前候補の重みを減衰)、
 * 「ここにする」でcomplete→決定画面へ合流する。条件選択UIはCandidateFilterFormで共通化。
 */

interface GachaResult {
  sessionId: string;
  pick: ScoredRestaurant;
}

export default function GachaScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CandidateFilter>({});
  const [result, setResult] = useState<GachaResult | null>(null);
  // 抽選演出中はtrue。結果(result)は先に確定しておき、演出終了で開示する。
  const [spinning, setSpinning] = useState(false);

  const { data: pool } = useQuery({
    queryKey: ["restaurants", "candidates", filter],
    queryFn: () => localSqliteRepository.restaurants.pickCandidates(filter),
  });

  const scored = useMemo(
    () => (pool ? scoreCandidates(pool, { now: new Date(), selectedTagIds: filter.tagIds }) : []),
    [pool, filter.tagIds],
  );

  const spinMutation = useMutation({
    mutationFn: async () => {
      // 候補スナップショットの永続化はRepository側。抽選自体は画面でドメイン純関数を使う。
      const session = await localSqliteRepository.decisions.startSession("gacha", filter);
      return session.id;
    },
    onSuccess: (sessionId) => {
      setResult({ sessionId, pick: weightedRandomPick(scored) });
      // 候補が1つだけなら演出なしで即開示する。
      setSpinning(scored.length > 1);
    },
  });

  const decideMutation = useMutation({
    mutationFn: async (current: GachaResult) => {
      await localSqliteRepository.decisions.complete(current.sessionId, current.pick.restaurant.id);
      return current;
    },
    onSuccess: (current) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      router.push({
        pathname: "/decide/result",
        params: { sessionId: current.sessionId, restaurantId: current.pick.restaurant.id },
      });
    },
  });

  const reroll = () => {
    setResult(
      (current) => current && { ...current, pick: rerollPick(scored, current.pick.restaurant.id) },
    );
    setSpinning(scored.length > 1);
  };

  if (result && spinning) {
    return <GachaSpinner candidates={scored} onDone={() => setSpinning(false)} />;
  }

  if (result) {
    return (
      <ResultView
        pick={result.pick}
        canReroll={scored.length > 1}
        deciding={decideMutation.isPending}
        onDecide={() => decideMutation.mutate(result)}
        onReroll={reroll}
        onBack={() => setResult(null)}
      />
    );
  }

  return (
    <CandidateFilterForm
      filter={filter}
      onChangeFilter={setFilter}
      submitLabel="この条件で回す"
      buildCountText={(count) => `${count}店から抽選します`}
      onSubmit={() => spinMutation.mutate()}
      submitting={spinMutation.isPending}
    />
  );
}

/** 抽選演出のカード切替間隔(ms)。この倍率で減速し、上限に達したら結果を開示する。 */
const SPIN_START_DELAY_MS = 60;
const SPIN_DECELERATION = 1.18;
const SPIN_END_DELAY_MS = 360;

/**
 * ガチャの抽選演出。「抽選中…」の表示とともに候補カードが高速で切り替わり、
 * ルーレットのように減速して1店に決まる感覚を出す。結果自体は演出前に確定済み。
 */
function GachaSpinner({
  candidates,
  onDone,
}: {
  candidates: ScoredRestaurant[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let delay = SPIN_START_DELAY_MS;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      if (cancelled) {
        return;
      }
      delay = delay * SPIN_DECELERATION;
      if (delay >= SPIN_END_DELAY_MS) {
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
    // 演出はマウント時に1回だけ回す(spinning中しか描画されないため、再抽選のたびに再マウントされる)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 演出中に候補リストが再計算されて縮んでも範囲外参照しない。
  const restaurant = candidates[index % candidates.length].restaurant;

  return (
    <View style={styles.spinnerContainer}>
      <Text style={styles.spinnerTitle}>抽選中…</Text>
      <View style={styles.spinnerCard}>
        {restaurant.thumbnailUrl ? (
          <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.spinnerImage} />
        ) : (
          <View style={[styles.spinnerImage, styles.spinnerPlaceholder]}>
            <Ionicons name="restaurant-outline" size={44} color="#9CA3AF" />
          </View>
        )}
        <View style={styles.spinnerBody}>
          <Text style={styles.spinnerName} numberOfLines={1}>
            {restaurant.name}
          </Text>
          {!!restaurant.genre && <Text style={styles.spinnerGenre}>{restaurant.genre}</Text>}
        </View>
      </View>
      <Text style={styles.spinnerHint}>{candidates.length}店から選んでいます</Text>
    </View>
  );
}

/**
 * 抽選結果カード。表示はアプリ内データ+寄与上位要素の理由文のみ (docs/specs/scoring.md #提案理由の生成)。
 * カードのタップで表示専用の店舗プレビューを開ける。
 */
function ResultView({
  pick,
  canReroll,
  deciding,
  onDecide,
  onReroll,
  onBack,
}: {
  pick: ScoredRestaurant;
  canReroll: boolean;
  deciding: boolean;
  onDecide: () => void;
  onReroll: () => void;
  onBack: () => void;
}) {
  const restaurant = pick.restaurant;
  const meta = [restaurant.genre, restaurant.area, restaurant.nearestStation, restaurant.priceRange]
    .filter(Boolean)
    .join(" / ");
  const reasons = buildSuggestionReasons(pick, new Date());

  return (
    <View style={styles.resultContainer}>
      <Pressable
        style={[styles.card, restaurant.hallOfFame && styles.cardHof]}
        onPress={() =>
          router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurant.id } })
        }
      >
        {restaurant.thumbnailUrl && (
          <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.cardImage} />
        )}
        <View style={styles.cardBody}>
          <RatingSummaryRows restaurant={restaurant} />
          <Text style={styles.cardName}>{restaurant.name}</Text>
          {meta.length > 0 && <Text style={styles.cardMeta}>{meta}</Text>}
          {reasons.length > 0 && (
            <View style={styles.reasons}>
              {reasons.map((reason) => (
                <Text key={reason} style={styles.reason}>
                  ・{reason}
                </Text>
              ))}
            </View>
          )}
          {restaurant.tags.length > 0 && (
            <View style={styles.tags}>
              {restaurant.tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} size="sm" />
              ))}
            </View>
          )}
        </View>
      </Pressable>

      <View style={styles.resultActions}>
        <Button label="ここにする" onPress={onDecide} disabled={deciding} />
        {canReroll && <Button label="もう一回" variant="secondary" onPress={onReroll} />}
        <Pressable onPress={onBack} hitSlop={8} style={styles.backLink}>
          <Text style={styles.backLinkText}>条件を選び直す</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  resultContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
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
  cardHof: { backgroundColor: colors.goldSoft },
  cardImage: { height: 150, width: "100%" },
  cardBody: { padding: 18, gap: 8 },
  cardName: { fontSize: 24, fontWeight: "800" },
  cardMeta: { fontSize: 13, color: "#6B7280" },
  reasons: { marginTop: 4, gap: 2 },
  reason: { fontSize: 13, color: "#374151" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  resultActions: { gap: 10 },
  backLink: { alignSelf: "center", paddingVertical: 6 },
  backLinkText: { fontSize: 14, fontWeight: "600", color: "#6B7280" },
  spinnerContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
  spinnerTitle: { fontSize: 22, fontWeight: "800", textAlign: "center" },
  spinnerCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  spinnerImage: { height: 150, width: "100%" },
  spinnerPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E5E7EB",
  },
  spinnerBody: { padding: 18, gap: 4, alignItems: "center" },
  spinnerName: { fontSize: 22, fontWeight: "800" },
  spinnerGenre: { fontSize: 13, color: "#6B7280" },
  spinnerHint: { fontSize: 13, color: "#9CA3AF", textAlign: "center" },
});
