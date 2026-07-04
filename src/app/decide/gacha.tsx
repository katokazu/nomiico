import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { rerollPick, weightedRandomPick } from "@/domain/decisionEngine";
import type { CandidateFilter, Tag } from "@/domain/models";
import { buildSuggestionReasons, scoreCandidates, type ScoredRestaurant } from "@/domain/scoring";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";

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

  const reroll = () =>
    setResult(
      (current) => current && { ...current, pick: rerollPick(scored, current.pick.restaurant.id) },
    );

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
  const stars = "★".repeat(restaurant.desireLevel) + "☆".repeat(5 - restaurant.desireLevel);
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
          <Text style={styles.cardStars}>行きたい度 {stars}</Text>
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
                <Text key={tag.id} style={styles.tag}>
                  {tagLabel(tag)}
                </Text>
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

function tagLabel(tag: Tag): string {
  return tag.icon ? `${tag.icon} ${tag.name}` : tag.name;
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
  cardHof: { backgroundColor: "#FEF9C3" },
  cardImage: { height: 150, width: "100%" },
  cardBody: { padding: 18, gap: 8 },
  cardStars: { fontSize: 12, fontWeight: "700", color: "#B45309" },
  cardName: { fontSize: 24, fontWeight: "800" },
  cardMeta: { fontSize: 13, color: "#6B7280" },
  reasons: { marginTop: 4, gap: 2 },
  reason: { fontSize: 13, color: "#374151" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  tag: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
    backgroundColor: "#F3F4F6",
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    overflow: "hidden",
  },
  resultActions: { gap: 10 },
  backLink: { alignSelf: "center", paddingVertical: 6 },
  backLinkText: { fontSize: 14, fontWeight: "600", color: "#6B7280" },
});
