import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState, type ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { rerollPick, weightedRandomPick } from "@/domain/decisionEngine";
import type { CandidateFilter } from "@/domain/models";
import { buildSuggestionReasons, scoreCandidates, type ScoredRestaurant } from "@/domain/scoring";
import { Button } from "@/ui/Button";

/**
 * ガチャモード (docs/specs/decide-flow.md #モード1-ガチャ)。
 *
 * 条件(すべて任意)で母集合を絞り、「この条件で回す」でセッション開始+スコア重み付き抽選。
 * 「もう一回」は同一セッションのままrerollPick(直前候補の重みを減衰)、
 * 「ここにする」でcomplete→決定画面へ合流する。
 * 人数フィルタは絞り込みに使える店舗データが無いためMVPでは出さない。
 * シーンはsituationカテゴリのタグをtagIdsとして渡す(f_contextにも効く)。
 */

const BUDGET_OPTIONS = [2000, 3000, 5000, 10000];

/** 候補ゼロ時に1つずつ外して件数を提案するフィルタ条件 (docs/specs/decide-flow.md #edge-cases)。 */
type RelaxKey = "area" | "genre" | "budgetMax" | "tagIds";
const RELAX_LABELS: Record<RelaxKey, string> = {
  area: "エリア",
  genre: "ジャンル",
  budgetMax: "予算",
  tagIds: "シーン",
};

interface RelaxSuggestion {
  label: string;
  count: number;
  nextFilter: CandidateFilter;
}

interface GachaResult {
  sessionId: string;
  pick: ScoredRestaurant;
}

export default function GachaScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CandidateFilter>({});
  const [result, setResult] = useState<GachaResult | null>(null);

  // フィルタ選択肢の導出元(未アーカイブ全体)。エリア/ジャンルは保存済みデータのdistinct値。
  const { data: allPool } = useQuery({
    queryKey: ["restaurants", "candidates", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.pickCandidates({ includeVisited: true }),
  });

  const { data: pool, isLoading } = useQuery({
    queryKey: ["restaurants", "candidates", filter],
    queryFn: () => localSqliteRepository.restaurants.pickCandidates(filter),
  });

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const sceneTags = useMemo(
    () => (tags ?? []).filter((tag) => tag.category === "situation"),
    [tags],
  );

  const areas = useMemo(() => distinct((allPool ?? []).map((r) => r.area)), [allPool]);
  const genres = useMemo(() => distinct((allPool ?? []).map((r) => r.genre)), [allPool]);

  const scored = useMemo(
    () =>
      pool ? scoreCandidates(pool, { now: new Date(), selectedTagIds: filter.tagIds }) : [],
    [pool, filter.tagIds],
  );

  // 候補ゼロ時: 各条件を1つ外した場合と訪問済み包含の件数を計算して緩和を提案する。
  const { data: relaxSuggestions } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "relax"],
    enabled: pool?.length === 0,
    queryFn: async () => {
      const suggestions: RelaxSuggestion[] = [];
      const activeKeys = (Object.keys(RELAX_LABELS) as RelaxKey[]).filter((key) =>
        key === "tagIds" ? (filter.tagIds?.length ?? 0) > 0 : filter[key] !== undefined,
      );
      for (const key of activeKeys) {
        const nextFilter = { ...filter };
        delete nextFilter[key];
        const count = (await localSqliteRepository.restaurants.pickCandidates(nextFilter)).length;
        if (count > 0) {
          suggestions.push({ label: `${RELAX_LABELS[key]}条件を外す`, count, nextFilter });
        }
      }
      if (!filter.includeVisited) {
        const nextFilter = { ...filter, includeVisited: true };
        const count = (await localSqliteRepository.restaurants.pickCandidates(nextFilter)).length;
        if (count > 0) {
          suggestions.push({ label: "訪問済みも含める", count, nextFilter });
        }
      }
      return suggestions;
    },
  });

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
      (current) =>
        current && { ...current, pick: rerollPick(scored, current.pick.restaurant.id) },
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.lead}>条件はすべて任意です。選ぶほど候補が絞られます。</Text>

      {areas.length > 0 && (
        <FilterSection label="エリア">
          {areas.map((area) => (
            <Chip
              key={area}
              label={area}
              selected={filter.area === area}
              onPress={() =>
                setFilter((f) => ({ ...f, area: f.area === area ? undefined : area }))
              }
            />
          ))}
        </FilterSection>
      )}

      {genres.length > 0 && (
        <FilterSection label="ジャンル">
          {genres.map((genre) => (
            <Chip
              key={genre}
              label={genre}
              selected={filter.genre === genre}
              onPress={() =>
                setFilter((f) => ({ ...f, genre: f.genre === genre ? undefined : genre }))
              }
            />
          ))}
        </FilterSection>
      )}

      {sceneTags.length > 0 && (
        <FilterSection label="シーン">
          {sceneTags.map((tag) => (
            <Chip
              key={tag.id}
              label={tag.name}
              selected={(filter.tagIds ?? []).includes(tag.id)}
              onPress={() =>
                setFilter((f) => {
                  const current = f.tagIds ?? [];
                  const next = current.includes(tag.id)
                    ? current.filter((id) => id !== tag.id)
                    : [...current, tag.id];
                  return { ...f, tagIds: next.length > 0 ? next : undefined };
                })
              }
            />
          ))}
        </FilterSection>
      )}

      <FilterSection label="予算">
        {BUDGET_OPTIONS.map((budget) => (
          <Chip
            key={budget}
            label={`〜${budget.toLocaleString()}円`}
            selected={filter.budgetMax === budget}
            onPress={() =>
              setFilter((f) => ({
                ...f,
                budgetMax: f.budgetMax === budget ? undefined : budget,
              }))
            }
          />
        ))}
      </FilterSection>

      <FilterSection label="その他">
        <Chip
          label="訪問済みも含める"
          selected={!!filter.includeVisited}
          onPress={() =>
            setFilter((f) => ({ ...f, includeVisited: f.includeVisited ? undefined : true }))
          }
        />
      </FilterSection>

      {pool?.length === 0 && (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>この条件に合う候補がありません</Text>
          {(relaxSuggestions ?? []).map((suggestion) => (
            <Pressable
              key={suggestion.label}
              style={styles.relaxRow}
              onPress={() => setFilter(suggestion.nextFilter)}
            >
              <Text style={styles.relaxText}>
                {suggestion.label}と{suggestion.count}店
              </Text>
            </Pressable>
          ))}
          {relaxSuggestions?.length === 0 && (
            <>
              <Text style={styles.emptyBody}>保存済みの候補がまだ足りないようです。</Text>
              <Button label="お店を登録" onPress={() => router.push("/restaurant-form")} />
            </>
          )}
        </View>
      )}

      <View style={styles.footer}>
        {!isLoading && pool && pool.length > 0 && (
          <Text style={styles.count}>{pool.length}店から抽選します</Text>
        )}
        <Button
          label="この条件で回す"
          onPress={() => spinMutation.mutate()}
          disabled={!pool || pool.length === 0 || spinMutation.isPending}
        />
      </View>
    </ScrollView>
  );
}

/** 抽選結果カード。表示はアプリ内データ+寄与上位要素の理由文のみ (docs/specs/scoring.md #提案理由の生成)。 */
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
      <View style={styles.card}>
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
                  {tag.name}
                </Text>
              ))}
            </View>
          )}
        </View>
      </View>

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

function FilterSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, selected && styles.chipSelected]}>
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

function distinct(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => !!value))];
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: 20, gap: 16, paddingBottom: 32 },
  lead: { fontSize: 13, color: "#6B7280" },
  section: { gap: 8 },
  sectionLabel: { fontSize: 13, fontWeight: "700", color: "#374151" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#FFFFFF",
  },
  chipSelected: { borderColor: "#208AEF", backgroundColor: "#EBF5FE" },
  chipLabel: { fontSize: 13, fontWeight: "600", color: "#4B5563" },
  chipLabelSelected: { color: "#1170C7" },
  empty: { backgroundColor: "#F3F4F6", borderRadius: 16, padding: 16, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: "700" },
  emptyBody: { fontSize: 13, color: "#4B5563" },
  relaxRow: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  relaxText: { fontSize: 14, fontWeight: "700", color: "#1170C7" },
  footer: { gap: 8, marginTop: 8 },
  count: { fontSize: 13, fontWeight: "700", color: "#374151", textAlign: "center" },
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
