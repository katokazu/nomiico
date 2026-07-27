import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { DECISION_PREFILTER_LIMIT } from "@/config/scoring";
import { colors, hofSurface, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import { parseCandidateFilterParam } from "@/domain/candidateFilterCriteria";
import {
  GACHA_MULTI_PICK_COUNT,
  rerollPick,
  rerollPickMany,
  weightedRandomPick,
  weightedRandomPickMany,
} from "@/domain/decisionEngine";
import type { CandidateFilter } from "@/domain/models";
import { buildSuggestionReasons, scoreCandidates, type ScoredRestaurant } from "@/domain/scoring";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingSummaryRows, StatusIcons } from "@/ui/RestaurantIndicators";
import { TagChip } from "@/ui/TagChip";

/**
 * ガチャモード (docs/specs/decide-flow.md #モード1-ガチャ)。
 *
 * 条件(すべて任意)で母集合を絞り、「この条件で回す」でセッション開始+スコア重み付き抽選。
 * 抽選モードは2つ: 1件モードは即その店を提示し、3件モードは非復元抽選で3候補を出して
 * 最後の1件をユーザーが選ぶ。「もう一回」は同一セッションのまま直前候補の重みを減衰して
 * 引き直し、「ここにする」でcomplete→決定画面へ合流する。条件選択UIはCandidateFilterFormで共通化。
 */

type PickMode = "single" | "triple";

interface GachaResult {
  sessionId: string;
  picks: ScoredRestaurant[];
}

export default function GachaScreen() {
  const queryClient = useQueryClient();
  // 呼び出し元が条件を用意している場合(振り返りの「この中から決める」など)は
  // その条件で条件選択を開く。壊れた値は条件なしとして扱う。
  const { filter: filterParam } = useLocalSearchParams<{ filter?: string }>();
  const [filter, setFilter] = useState<CandidateFilter>(() =>
    parseCandidateFilterParam(filterParam),
  );
  const [pickMode, setPickMode] = useState<PickMode>("single");
  const [result, setResult] = useState<GachaResult | null>(null);
  // 抽選演出中はtrue。結果(result)は先に確定しておき、演出終了で開示する。
  const [spinning, setSpinning] = useState(false);

  const { data: pool } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "decision-prefilter"],
    queryFn: () =>
      localSqliteRepository.restaurants.pickCandidates(filter, {
        limit: DECISION_PREFILTER_LIMIT,
        orderBy: "decisionPrefilter",
      }),
  });

  const scored = useMemo(
    () => (pool ? scoreCandidates(pool, { now: new Date(), selectedTagIds: filter.tagIds }) : []),
    [pool, filter.tagIds],
  );

  const drawCount = pickMode === "single" ? 1 : GACHA_MULTI_PICK_COUNT;

  const spinMutation = useMutation({
    mutationFn: async () => {
      // 候補スナップショットの永続化はRepository側。抽選自体は画面でドメイン純関数を使う。
      const session = await localSqliteRepository.decisions.startSession("gacha", filter, {
        candidateLimit: DECISION_PREFILTER_LIMIT,
      });
      return session.id;
    },
    onSuccess: (sessionId) => {
      const picks =
        pickMode === "single"
          ? [weightedRandomPick(scored)]
          : weightedRandomPickMany(scored, drawCount);
      setResult({ sessionId, picks });
      // 候補が1つだけなら演出なしで即開示する。
      setSpinning(scored.length > 1);
    },
  });

  const decideMutation = useMutation({
    mutationFn: async ({ sessionId, restaurantId }: { sessionId: string; restaurantId: string }) => {
      await localSqliteRepository.decisions.complete(sessionId, restaurantId);
      return { sessionId, restaurantId };
    },
    onSuccess: ({ sessionId, restaurantId }) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      router.push({
        pathname: "/decide/result",
        params: { sessionId, restaurantId },
      });
    },
  });

  const reroll = () => {
    setResult((current) => {
      if (!current) {
        return current;
      }
      const previousIds = current.picks.map((pick) => pick.restaurant.id);
      const picks =
        pickMode === "single"
          ? [rerollPick(scored, previousIds[0])]
          : rerollPickMany(scored, previousIds, drawCount);
      return { ...current, picks };
    });
    setSpinning(scored.length > 1);
  };

  if (result && spinning) {
    return <GachaSpinner candidates={scored} onDone={() => setSpinning(false)} />;
  }

  if (result && pickMode === "single") {
    return (
      <SingleResultView
        pick={result.picks[0]}
        canReroll={scored.length > 1}
        deciding={decideMutation.isPending}
        onDecide={() =>
          decideMutation.mutate({
            sessionId: result.sessionId,
            restaurantId: result.picks[0].restaurant.id,
          })
        }
        onReroll={reroll}
        onBack={() => setResult(null)}
      />
    );
  }

  if (result) {
    return (
      <TripleResultView
        picks={result.picks}
        canReroll={scored.length > result.picks.length}
        deciding={decideMutation.isPending}
        onDecide={(restaurantId) =>
          decideMutation.mutate({ sessionId: result.sessionId, restaurantId })
        }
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
      buildCountText={(count) =>
        count > DECISION_PREFILTER_LIMIT
          ? `${count}店のうち有力候補${DECISION_PREFILTER_LIMIT}店から抽選します`
          : `${count}店から抽選します`
      }
      onSubmit={() => spinMutation.mutate()}
      submitting={spinMutation.isPending}
      aboveSubmit={<PickModeSelector mode={pickMode} onChange={setPickMode} />}
    />
  );
}

/** 抽選モード選択。1件=おまかせ即決、3件=候補を引いて最後は自分で選ぶ。 */
function PickModeSelector({
  mode,
  onChange,
}: {
  mode: PickMode;
  onChange: (mode: PickMode) => void;
}) {
  const option = (value: PickMode, icon: string, title: string, caption: string) => {
    const selected = mode === value;
    return (
      <Pressable
        style={[styles.modeOption, selected && styles.modeOptionSelected]}
        onPress={() => onChange(value)}
      >
        <Ionicons
          name={icon as React.ComponentProps<typeof Ionicons>["name"]}
          size={20}
          color={selected ? colors.primaryDark : colors.faint}
        />
        <Text style={[styles.modeTitle, selected && styles.modeTitleSelected]}>{title}</Text>
        <Text style={styles.modeCaption}>{caption}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.modeSection}>
      <Text style={styles.modeSectionLabel}>抽選モード</Text>
      <View style={styles.modeRow}>
        {option("single", "dice-outline", "1件おまかせ", "その場で1店に決める")}
        {option("triple", "albums-outline", "3件から選ぶ", "3候補を引いて自分で決める")}
      </View>
    </View>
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
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.spinnerImage} iconSize={44} />
        <View style={styles.spinnerBody}>
          <Text style={styles.spinnerName} numberOfLines={1}>
            {restaurant.name}
          </Text>
          {restaurant.genres.length > 0 && (
            <Text style={styles.spinnerGenre}>{restaurant.genres[0].name}</Text>
          )}
        </View>
      </View>
      <Text style={styles.spinnerHint}>{candidates.length}店から選んでいます</Text>
    </View>
  );
}

/**
 * 1件モードの抽選結果カード。表示はアプリ内データ+寄与上位要素の理由文のみ
 * (docs/specs/scoring.md #提案理由の生成)。カードのタップで表示専用の店舗プレビューを開ける。
 */
function SingleResultView({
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
  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    restaurant.priceRange,
  ]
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
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.cardImage} iconSize={44} />
        <View style={styles.cardBody}>
          <RatingSummaryRows restaurant={restaurant} />
          <View style={styles.cardTitleLine}>
            <Text style={styles.cardName}>{restaurant.name}</Text>
            <StatusIcons restaurant={restaurant} size={18} />
          </View>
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

/**
 * 3件モードの抽選結果。3候補(母集合が少なければ全件)を並べ、各カードの
 * 「ここにする」で決定する。カード本体のタップは店舗プレビュー(1件モードと同じ)。
 */
function TripleResultView({
  picks,
  canReroll,
  deciding,
  onDecide,
  onReroll,
  onBack,
}: {
  picks: ScoredRestaurant[];
  canReroll: boolean;
  deciding: boolean;
  onDecide: (restaurantId: string) => void;
  onReroll: () => void;
  onBack: () => void;
}) {
  return (
    <ScrollView style={styles.tripleScreen} contentContainerStyle={styles.tripleContainer}>
      <Text style={styles.tripleLead}>この{picks.length}店から選んでください</Text>
      {picks.map((pick) => {
        const restaurant = pick.restaurant;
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
            style={[styles.tripleCard, restaurant.hallOfFame && styles.cardHof]}
            onPress={() =>
              router.push({
                pathname: "/restaurant-preview" as never,
                params: { id: restaurant.id },
              })
            }
          >
            <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.tripleImage} />
            <View style={styles.tripleBody}>
              <RatingSummaryRows restaurant={restaurant} />
              <View style={styles.cardTitleLine}>
                <Text style={styles.tripleName}>{restaurant.name}</Text>
                <StatusIcons restaurant={restaurant} size={16} />
              </View>
              {meta.length > 0 && <Text style={styles.cardMeta}>{meta}</Text>}
              <Button
                label="ここにする"
                onPress={() => onDecide(restaurant.id)}
                disabled={deciding}
              />
            </View>
          </Pressable>
        );
      })}

      <View style={styles.resultActions}>
        {canReroll && <Button label="もう一回" variant="secondary" onPress={onReroll} />}
        <Pressable onPress={onBack} hitSlop={8} style={styles.backLink}>
          <Text style={styles.backLinkText}>条件を選び直す</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    resultContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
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
    cardHof: { ...hofSurface(c) },
    cardImage: { height: 150, width: "100%" },
    cardBody: { padding: 18, gap: 8 },
    cardTitleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardName: { fontSize: 24, fontWeight: "800", flexShrink: 1, color: c.ink },
    cardMeta: { fontSize: 13, color: c.sub },
    reasons: { marginTop: 4, gap: 2 },
    reason: { fontSize: 13, color: c.body },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
    resultActions: { gap: 10 },
    backLink: { alignSelf: "center", paddingVertical: 6 },
    backLinkText: { fontSize: 14, fontWeight: "600", color: c.sub },
    tripleScreen: { flex: 1 },
    tripleContainer: { padding: 20, gap: 14, paddingBottom: 32 },
    tripleLead: { fontSize: 15, fontWeight: "800", textAlign: "center", color: c.ink },
    tripleCard: {
      backgroundColor: c.surface,
      borderRadius: 16,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.1,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    },
    tripleImage: { height: 110, width: "100%" },
    tripleBody: { padding: 14, gap: 8 },
    tripleName: { fontSize: 19, fontWeight: "800", flexShrink: 1, color: c.ink },
    modeSection: { gap: 8 },
    modeSectionLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    modeRow: { flexDirection: "row", gap: 10 },
    modeOption: {
      flex: 1,
      alignItems: "center",
      gap: 4,
      borderWidth: 1.5,
      borderColor: c.border,
      borderRadius: 14,
      backgroundColor: c.surface,
      paddingVertical: 12,
      paddingHorizontal: 8,
    },
    modeOptionSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    modeTitle: { fontSize: 14, fontWeight: "700", color: c.sub },
    modeTitleSelected: { color: c.primaryDark },
    modeCaption: { fontSize: 11, color: c.faint, textAlign: "center" },
    spinnerContainer: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    spinnerTitle: { fontSize: 22, fontWeight: "800", textAlign: "center", color: c.ink },
    spinnerCard: {
      backgroundColor: c.surface,
      borderRadius: 20,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    spinnerImage: { height: 150, width: "100%" },
    spinnerBody: { padding: 18, gap: 4, alignItems: "center" },
    spinnerName: { fontSize: 22, fontWeight: "800", color: c.ink },
    spinnerGenre: { fontSize: 13, color: c.sub },
    spinnerHint: { fontSize: 13, color: c.faint, textAlign: "center" },
  }),
);
