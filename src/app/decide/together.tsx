import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, hofSurface, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import {
  RANKING_PICK_LIMIT,
  rankingPoints,
  tallyWinners,
  uniformPick,
} from "@/domain/decisionEngine";
import { DEFAULT_HANDOFF, maskForHandoff, type HandoffSettings } from "@/domain/handoff";
import type { CandidateFilter, Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { scoreCandidates } from "@/domain/scoring";
import { endHandoff, startHandoff, useHandoffStore } from "@/services/handoff";
import { completeDecision, refreshDecisionQueries } from "@/state/decisionQueries";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { HandoffContent } from "@/ui/HandoffGate";
import { HandoffReturn } from "@/ui/HandoffReturn";
import { HandoffRow } from "@/ui/HandoffRow";
import { HandoffSettingsFields } from "@/ui/HandoffSettingsFields";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { RatingBadges, StatusIcons } from "@/ui/RestaurantIndicators";
import { RouletteSpinner } from "@/ui/RouletteSpinner";
import { showToast } from "@/ui/Toast";

/**
 * みんなで(投票制/順位制) (docs/specs/decide-flow.md #モード4みんなで回し決め)。
 *
 * 1台のスマホを友人間で回し、順番にタップする。招待リンク・アカウント・同期サーバー不要。
 * 条件選択(共通フォーム)→決め方と人数→回し決め→結果の4段階。
 * 投票制は1人1票をcastVote、順位制は行きたい順(上位3件に3/2/1点)をcastRankingで記録し、
 * 全員終了でtally最大の店に決定→complete→decide/resultへ合流(他モードと同じ)。
 * 同点1位の決着は未決事項のため、v1はルーレット(等確率)か手動タップへ流す。
 * 参加者個人の識別子は保存せず、集計(tally)のみ持つ。
 *
 * 手渡しの保護が有効なら、はじめてから持ち主に戻るまでの画面を HandoffContent に出す
 * (docs/specs/follow-up/pins-and-personalization.md PLUS04)。そこには maskForHandoff を通した値だけを渡す。
 */

type TogetherVariant = "vote" | "ranking";
type Stage = "filter" | "setup" | "play" | "handoff" | "result";
type TogetherCandidateLimit = 3 | 5;

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 12;
const TOGETHER_CANDIDATE_LIMIT_OPTIONS: TogetherCandidateLimit[] = [3, 5];

export default function TogetherScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CandidateFilter>({});
  const [variant, setVariant] = useState<TogetherVariant>("vote");
  const [participantCount, setParticipantCount] = useState(3);
  const [candidateLimit, setCandidateLimit] = useState<TogetherCandidateLimit>(3);
  const [stage, setStage] = useState<Stage>("filter");
  const [sessionId, setSessionId] = useState<string | null>(null);
  /** セッション候補(スコア降順)。スナップショットの永続化はRepository側。 */
  const [candidates, setCandidates] = useState<Restaurant[]>([]);
  /** 累積集計。DB(decision_candidates.tally)への書き込みは後追いで、画面はこちらで進行する。 */
  const [tally, setTally] = useState<Record<string, number>>({});
  const [participantsDone, setParticipantsDone] = useState(0);
  /** 現在の参加者の選択。voteは1件、rankingは行きたい順に最大RANKING_PICK_LIMIT件。 */
  const [selection, setSelection] = useState<string[]>([]);
  const [roulettePick, setRoulettePick] = useState<Restaurant | null>(null);
  const [rouletteSpinning, setRouletteSpinning] = useState(false);
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const handoff = preferences?.handoff ?? DEFAULT_HANDOFF;
  const guarded = useHandoffStore((state) => state.active);
  /** ほかのアプリから戻ったとき、投票の途中ではなく受け渡しの案内から始める。 */
  const [paused, setPaused] = useState(false);
  /** 持ち主に返すところ。決まった店があれば、返したあとに結果を開く。 */
  const [returning, setReturning] = useState<
    { decided: { sessionId: string; restaurantId: string } } | { decided: null } | null
  >(null);

  useEffect(() => {
    if (!guarded) return;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") setPaused(true);
    });
    return () => subscription.remove();
  }, [guarded]);

  const startMutation = useSingleMutation({
    mutationFn: async () => {
      const session = await localSqliteRepository.decisions.startSession(variant, filter, {
        participantCount,
        candidateLimit,
      });
      const pool = await localSqliteRepository.restaurants.pickCandidates(filter, {
        limit: candidateLimit,
        orderBy: "decisionPrefilter",
      });
      const scored = scoreCandidates(pool, { now: new Date(), selectedTagIds: filter.tagIds });
      const list = [...scored]
        .sort((a, b) => b.score - a.score)
        .slice(0, candidateLimit)
        .map((item) => item.restaurant);
      return { sessionId: session.id, candidates: list };
    },
    onSuccess: (started) => {
      setSessionId(started.sessionId);
      setCandidates(started.candidates);
      setTally({});
      setParticipantsDone(0);
      setSelection([]);
      setPaused(false);
      setReturning(null);
      if (handoff.enabled) startHandoff();
      // 候補1件は回さず即確定提示 (docs/specs/decide-flow.md #edge-cases)。
      setStage(started.candidates.length === 1 ? "result" : "play");
    },
    onError: () => showToast("始められませんでした。もう一度お試しください"),
  });

  // 集計は画面へ即時反映し、DB書き込みは後追い。失敗してもセッション内の進行は
  // 止めない (docs/patterns/implementation-patterns.md #エラーハンドリング)。
  const castMutation = useMutation({
    mutationFn: (picked: string[]) =>
      variant === "vote"
        ? localSqliteRepository.decisions.castVote(sessionId!, picked[0])
        : localSqliteRepository.decisions.castRanking(sessionId!, picked),
  });

  const completeMutation = useSingleMutation<
    { sessionId: string; restaurantId: string },
    string
  >({
    mutationFn: async (restaurantId) => {
      return { sessionId: await completeDecision(sessionId!, restaurantId), restaurantId };
    },
    onSuccess: (completed) => {
      refreshDecisionQueries(queryClient);
      setRouletteSpinning(false);
      if (guarded) setReturning({ decided: completed });
      else openResult(completed);
    },
    onError: () => {
      setRouletteSpinning(false);
      showToast("決定を保存できませんでした。もう一度お試しください");
    },
  });

  const openResult = (params: { sessionId: string; restaurantId: string }) =>
    router.push({ pathname: "/decide/result", params });

  const finishHandoff = () => {
    if (returning?.decided) openResult(returning.decided);
    else restart();
    setReturning(null);
    endHandoff();
  };

  const restart = () => {
    if (sessionId) {
      localSqliteRepository.decisions.cancel(sessionId).catch(() => {});
    }
    setSessionId(null);
    setCandidates([]);
    setTally({});
    setParticipantsDone(0);
    setSelection([]);
    setStage("filter");
    setRoulettePick(null);
    setRouletteSpinning(false);
  };

  /** 現時点の集計から勝者(同点なら複数)を求める。 */
  const computeWinners = () => {
    const winnerIds = tallyWinners(
      candidates.map((candidate) => ({
        restaurantId: candidate.id,
        tally: tally[candidate.id] ?? 0,
      })),
    );
    return candidates.filter((candidate) => winnerIds.includes(candidate.id));
  };

  const spinRoulette = () => {
    const winners = computeWinners();
    const pick = uniformPick(winners);
    setRoulettePick(pick);
    if (winners.length > 1) setRouletteSpinning(true);
    else completeMutation.mutate(pick.id);
  };

  const toggleSelect = (restaurantId: string) => {
    setSelection((prev) => {
      if (prev.includes(restaurantId)) {
        return prev.filter((id) => id !== restaurantId);
      }
      if (variant === "vote") {
        return [restaurantId];
      }
      return prev.length >= RANKING_PICK_LIMIT ? prev : [...prev, restaurantId];
    });
  };

  /** 現在の参加者の選択を集計へ反映し、次の人へ渡すか結果へ進む。 */
  const confirmSelection = () => {
    if (selection.length === 0) {
      return;
    }
    setTally((prev) => {
      const next = { ...prev };
      if (variant === "vote") {
        next[selection[0]] = (next[selection[0]] ?? 0) + 1;
      } else {
        for (const [index, id] of selection.entries()) {
          next[id] = (next[id] ?? 0) + rankingPoints(index);
        }
      }
      return next;
    });
    castMutation.mutate(selection);
    const done = participantsDone + 1;
    setParticipantsDone(done);
    setSelection([]);
    setStage(done >= participantCount ? "result" : "handoff");
  };

  if (stage === "filter") {
    return (
      <CandidateFilterForm
        filter={filter}
        onChangeFilter={setFilter}
        submitLabel="この条件でみんなで決める"
        buildCountText={(count) =>
          count > candidateLimit
            ? `${count}店のうちスコア上位${candidateLimit}店で決めます`
            : `${count}店で決めます`
        }
        onSubmit={() => setStage("setup")}
        submitting={false}
        aboveSubmit={
          <CandidateLimitSelector limit={candidateLimit} onChange={setCandidateLimit} />
        }
      />
    );
  }

  if (stage === "setup") {
    return (
      <SetupView
        variant={variant}
        participantCount={participantCount}
        starting={startMutation.isPending || !preferences}
        filter={filter}
        handoff={handoff}
        onChangeHandoff={(next) => void setPreference("handoff", next)}
        onChangeVariant={setVariant}
        onChangeParticipantCount={setParticipantCount}
        onStart={() => startMutation.mutate()}
        onBack={() => setStage("filter")}
      />
    );
  }

  if (guarded) {
    const masked = new Map(
      candidates.map((candidate) => [candidate.id, maskForHandoff(candidate, handoff.show)]),
    );
    const decidedName = returning?.decided && masked.get(returning.decided.restaurantId)?.name;
    const winners = computeWinners();
    const unit = variant === "vote" ? "票" : "点";
    const giveBack = () => setReturning({ decided: null });
    return (
      <HandoffContent>
        {returning ? (
          <HandoffReturn
            title={
              decidedName
                ? `「${decidedName}」に決まりました`
                : "スマホを持ち主に返してください"
            }
            body={
              decidedName
                ? "スマホを持ち主に返してください。地図などは、持ち主の画面で開けます。"
                : "ここまでの投票は消えます。"
            }
            onConfirmed={finishHandoff}
            onCancel={returning.decided ? undefined : () => setReturning(null)}
          />
        ) : paused || stage === "handoff" ? (
          <GuardedTurn
            title={
              stage === "result"
                ? "全員が終わりました"
                : stage === "handoff"
                  ? "次の人に渡してください"
                  : `${participantsDone + 1}人目の番です`
            }
            body={`${participantsDone} / ${participantCount}人が終えました。`}
            label={
              stage === "result"
                ? "結果を見る"
                : stage === "handoff"
                  ? `${participantsDone + 1}人目をはじめる`
                  : "続ける"
            }
            onContinue={() => {
              setPaused(false);
              if (stage === "handoff") setStage("play");
            }}
            onGiveBack={giveBack}
          />
        ) : rouletteSpinning && roulettePick ? (
          <RouletteSpinner
            candidates={winners.map((winner) => masked.get(winner.id)!)}
            onDone={() => completeMutation.mutate(roulettePick.id)}
          />
        ) : stage === "result" ? (
          <ScrollView contentContainerStyle={styles.resultContainer}>
            <Text style={styles.title}>
              {winners.length > 1 ? "同点で並びました" : `みんなの結果: ${winners[0].name}`}
            </Text>
            {winners.length > 1 ? (
              <>
                <Text style={styles.body}>
                  ルーレットで決めるか、同点のお店をタップして選んでください。
                </Text>
                <Button
                  label="ルーレットで決める"
                  onPress={spinRoulette}
                  disabled={completeMutation.isPending}
                />
              </>
            ) : (
              <Button
                label="ここにする"
                onPress={() => completeMutation.mutate(winners[0].id)}
                disabled={completeMutation.isPending}
              />
            )}
            {[...candidates]
              .sort((a, b) => (tally[b.id] ?? 0) - (tally[a.id] ?? 0))
              .map(({ id }) => {
                const top = winners.some((winner) => winner.id === id);
                return (
                  <HandoffRow
                    key={id}
                    restaurant={masked.get(id)!}
                    selected={top}
                    result={`${tally[id] ?? 0}${unit}`}
                    disabled={completeMutation.isPending}
                    onPress={
                      top && winners.length > 1 ? () => completeMutation.mutate(id) : undefined
                    }
                  />
                );
              })}
            <GiveBackLink onPress={giveBack} />
          </ScrollView>
        ) : (
          <View style={styles.playContainer}>
            <Text style={styles.progress}>
              {participantsDone + 1}人目 / {participantCount}人
            </Text>
            <Text style={styles.instruction}>{instructionOf(variant)}</Text>
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {candidates.map(({ id }) => {
                const order = selection.indexOf(id);
                const count = tally[id] ?? 0;
                return (
                  <HandoffRow
                    key={`${participantsDone}-${id}`}
                    restaurant={masked.get(id)!}
                    badge={variant === "ranking" && order >= 0 ? String(order + 1) : undefined}
                    selected={order >= 0}
                    result={count > 0 ? `${count}${unit}` : undefined}
                    onPress={() => toggleSelect(id)}
                  />
                );
              })}
            </ScrollView>
            <Button
              label={variant === "vote" ? "投票する" : "この順で確定"}
              onPress={confirmSelection}
              disabled={selection.length === 0}
            />
            <GiveBackLink onPress={giveBack} />
          </View>
        )}
      </HandoffContent>
    );
  }

  if (stage === "handoff") {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.title}>次の人に渡してください</Text>
        <Text style={styles.body}>
          {participantsDone} / {participantCount}人が{variant === "vote" ? "投票" : "順位づけ"}
          を終えました。
        </Text>
        <View style={styles.actions}>
          <Button
            label={`${participantsDone + 1}人目をはじめる`}
            onPress={() => setStage("play")}
          />
          <Pressable onPress={restart} accessibilityRole="button" style={styles.link}>
            <Text style={styles.linkText}>中断してやり直す</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (rouletteSpinning && roulettePick) {
    const winners = computeWinners();
    return (
      <RouletteSpinner
        candidates={winners}
        onDone={() => completeMutation.mutate(roulettePick.id)}
      />
    );
  }

  if (stage === "result") {
    const winners = computeWinners();
    return (
      <ResultView
        variant={variant}
        candidates={candidates}
        tally={tally}
        winners={winners}
        deciding={completeMutation.isPending}
        onDecide={(restaurantId) => completeMutation.mutate(restaurantId)}
        onRoulette={spinRoulette}
        onRestart={restart}
      />
    );
  }

  return (
    <View style={styles.playContainer}>
      <View style={styles.progressRow}>
        <Text style={styles.progress}>
          {participantsDone + 1}人目 / {participantCount}人
        </Text>
        <Text style={styles.progressSub}>{variant === "vote" ? "投票制" : "順位制"}</Text>
      </View>
      <Text style={styles.instruction}>
        {instructionOf(variant)}
      </Text>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {candidates.map((candidate) => (
          <CandidateRow
            key={candidate.id}
            restaurant={candidate}
            rank={variant === "ranking" ? selection.indexOf(candidate.id) : -1}
            selected={selection.includes(candidate.id)}
            tally={tally[candidate.id] ?? 0}
            tallyUnit={variant === "vote" ? "票" : "点"}
            onPress={() => toggleSelect(candidate.id)}
          />
        ))}
      </ScrollView>

      <View style={styles.actions}>
        <Button
          label={variant === "vote" ? "投票する" : "この順で確定"}
          onPress={confirmSelection}
          disabled={selection.length === 0}
        />
        <Pressable onPress={restart} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>中断してやり直す</Text>
        </Pressable>
      </View>
    </View>
  );
}

function instructionOf(variant: TogetherVariant): string {
  return variant === "vote"
    ? "行きたい店を1つ選んでください"
    : `行きたい順に最大${RANKING_PICK_LIMIT}店を選んでください(1位3点・2位2点・3位1点)`;
}

/** 手渡し中の、次の人への案内と、ほかのアプリから戻ったときの最初の画面。 */
function GuardedTurn({
  title,
  body,
  label,
  onContinue,
  onGiveBack,
}: {
  title: string;
  body: string;
  label: string;
  onContinue: () => void;
  onGiveBack: () => void;
}) {
  return (
    <View style={styles.centerContainer}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <Button label={label} onPress={onContinue} />
      <GiveBackLink onPress={onGiveBack} />
    </View>
  );
}

function GiveBackLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.giveBack} accessibilityRole="button">
      <Text style={styles.linkText}>やめて持ち主に返す</Text>
    </Pressable>
  );
}

/** 決め方(投票制/順位制)と人数の選択 (docs/specs/home-and-decision-ux.md #経路4)。 */
function SetupView({
  variant,
  participantCount,
  starting,
  filter,
  handoff,
  onChangeHandoff,
  onChangeVariant,
  onChangeParticipantCount,
  onStart,
  onBack,
}: {
  variant: TogetherVariant;
  participantCount: number;
  starting: boolean;
  filter: CandidateFilter;
  handoff: HandoffSettings;
  onChangeHandoff: (settings: HandoffSettings) => void;
  onChangeVariant: (variant: TogetherVariant) => void;
  onChangeParticipantCount: (count: number) => void;
  onStart: () => void;
  onBack: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.setupContainer}>
      <Text style={styles.sectionLabel}>決め方</Text>
      <VariantCard
        label="投票制"
        description="1人1票。得票がいちばん多い店に決定します。"
        selected={variant === "vote"}
        onPress={() => onChangeVariant("vote")}
      />
      <VariantCard
        label="順位制"
        description="行きたい順に選び、全員の合計点が高い店に決定します。"
        selected={variant === "ranking"}
        onPress={() => onChangeVariant("ranking")}
      />

      <Text style={styles.sectionLabel}>人数</Text>
      <View style={styles.stepperRow}>
        <Pressable
          style={[styles.stepperButton, participantCount <= MIN_PARTICIPANTS && styles.stepperDisabled]}
          disabled={participantCount <= MIN_PARTICIPANTS}
          onPress={() => onChangeParticipantCount(participantCount - 1)}
        >
          <Text style={styles.stepperButtonText}>−</Text>
        </Pressable>
        <Text style={styles.stepperValue}>{participantCount}人</Text>
        <Pressable
          style={[styles.stepperButton, participantCount >= MAX_PARTICIPANTS && styles.stepperDisabled]}
          disabled={participantCount >= MAX_PARTICIPANTS}
          onPress={() => onChangeParticipantCount(participantCount + 1)}
        >
          <Text style={styles.stepperButtonText}>＋</Text>
        </Pressable>
      </View>
      <Text style={styles.body}>1台のスマホを順番に回して入力します。</Text>
      <HandoffSettingsFields value={handoff} filter={filter} onChange={onChangeHandoff} />

      <View style={styles.actions}>
        <Button label="はじめる" onPress={onStart} disabled={starting} />
        <Pressable onPress={onBack} accessibilityRole="button" style={styles.link}>
          <Text style={styles.linkText}>条件を選び直す</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function VariantCard({
  label,
  description,
  selected,
  onPress,
}: {
  label: string;
  description: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={[styles.variantCard, selected && styles.variantCardSelected]} onPress={onPress}>
      <Text style={[styles.variantLabel, selected && styles.variantLabelSelected]}>{label}</Text>
      <Text style={styles.variantDescription}>{description}</Text>
    </Pressable>
  );
}

/** みんなで回す候補数。人数より先に必ず3件/5件へ絞り、選択疲れを避ける。 */
function CandidateLimitSelector({
  limit,
  onChange,
}: {
  limit: TogetherCandidateLimit;
  onChange: (limit: TogetherCandidateLimit) => void;
}) {
  return (
    <View style={styles.limitSection}>
      <Text style={styles.sectionLabel}>候補数</Text>
      <View style={styles.limitRow}>
        {TOGETHER_CANDIDATE_LIMIT_OPTIONS.map((option) => {
          const selected = limit === option;
          return (
            <Pressable
              key={option}
              style={[styles.limitOption, selected && styles.limitOptionSelected]}
              onPress={() => onChange(option)}
            >
              <Ionicons
                name={option === 3 ? "triangle-outline" : "apps-outline"}
                size={18}
                color={selected ? colors.primaryDark : colors.faint}
              />
              <Text style={[styles.limitOptionLabel, selected && styles.limitOptionLabelSelected]}>
                {option}件
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * 候補行。得票/得点は累積表示する (docs/specs/home-and-decision-ux.md #経路4)。
 * 行タップは選択なので、店舗プレビューは右端のアイコンから開く。
 */
function CandidateRow({
  restaurant,
  rank,
  selected,
  tally,
  tallyUnit,
  onPress,
}: {
  restaurant: Restaurant;
  rank: number;
  selected: boolean;
  tally: number;
  tallyUnit: string;
  onPress: () => void;
}) {
  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <Pressable
      style={[
        styles.candidateRow,
        restaurant.hallOfFame && styles.candidateRowHof,
        selected && styles.candidateRowSelected,
      ]}
      onPress={onPress}
    >
      {rank >= 0 && (
        <View style={styles.rankBadge}>
          <Text style={styles.rankBadgeText}>{rank + 1}</Text>
        </View>
      )}
      <RestaurantCover
        restaurant={restaurant}
        style={styles.candidateThumb}
        iconSize={16}
        showLabel={false}
      />
      <View style={styles.candidateBody}>
        <View style={styles.candidateTitleLine}>
          <Text style={styles.candidateName}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} size={13} />
        </View>
        {meta.length > 0 && <Text style={styles.candidateMeta}>{meta}</Text>}
        <RatingBadges restaurant={restaurant} size={12} />
      </View>
      {tally > 0 && (
        <Text style={styles.tallyText}>
          {tally}
          {tallyUnit}
        </Text>
      )}
      <PreviewLink restaurantId={restaurant.id} />
    </Pressable>
  );
}

/** 行タップの選択/決定と分離した、店舗プレビューを開くアイコンボタン。 */
function PreviewLink({ restaurantId }: { restaurantId: string }) {
  return (
    <Pressable
      onPress={() =>
        router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurantId } })
      }
      hitSlop={10}
    >
      <Ionicons name="information-circle-outline" size={22} color={colors.faint} />
    </Pressable>
  );
}

/**
 * 全員終了後の結果。tally最大の店に決定し、同点は未決事項のため
 * ルーレット(等確率)か同点候補のタップで決着する (docs/specs/decide-flow.md #モード4)。
 */
function ResultView({
  variant,
  candidates,
  tally,
  winners,
  deciding,
  onDecide,
  onRoulette,
  onRestart,
}: {
  variant: TogetherVariant;
  candidates: Restaurant[];
  tally: Record<string, number>;
  winners: Restaurant[];
  deciding: boolean;
  onDecide: (restaurantId: string) => void;
  onRoulette: () => void;
  onRestart: () => void;
}) {
  const tallyUnit = variant === "vote" ? "票" : "点";
  const standings = [...candidates].sort(
    (a, b) => (tally[b.id] ?? 0) - (tally[a.id] ?? 0),
  );
  const tie = winners.length > 1;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.resultContainer}>
      {tie ? (
        <>
          <Text style={styles.title}>同点で並びました</Text>
          <Text style={styles.body}>
            {winners.map((w) => w.name).join("・")}が{tally[winners[0].id] ?? 0}
            {tallyUnit}で同点です。ルーレットで決めるか、タップして選んでください。
          </Text>
          <Button label="ルーレットで決める" onPress={onRoulette} disabled={deciding} />
        </>
      ) : (
        <>
          <Text style={styles.eyebrow}>みんなの結果</Text>
          <Text style={styles.winnerName}>{winners[0].name}</Text>
          <Button label="ここにする" onPress={() => onDecide(winners[0].id)} disabled={deciding} />
        </>
      )}

      <Text style={styles.sectionLabel}>{variant === "vote" ? "得票" : "得点"}</Text>
      {standings.map((restaurant) => {
        const isWinner = winners.some((w) => w.id === restaurant.id);
        return (
          <Pressable
            key={restaurant.id}
            style={[
              styles.candidateRow,
              restaurant.hallOfFame && styles.candidateRowHof,
              isWinner && styles.candidateRowSelected,
            ]}
            disabled={deciding || !(tie && isWinner)}
            onPress={() => onDecide(restaurant.id)}
          >
            <RestaurantCover
              restaurant={restaurant}
              style={styles.candidateThumb}
              iconSize={16}
              showLabel={false}
            />
            <View style={styles.candidateBody}>
              <View style={styles.candidateTitleLine}>
                <Text style={styles.candidateName}>{restaurant.name}</Text>
                <StatusIcons restaurant={restaurant} size={13} />
              </View>
              <RatingBadges restaurant={restaurant} size={12} />
            </View>
            <Text style={styles.tallyText}>
              {tally[restaurant.id] ?? 0}
              {tallyUnit}
            </Text>
            <PreviewLink restaurantId={restaurant.id} />
          </Pressable>
        );
      })}

      <Pressable onPress={onRestart} accessibilityRole="button" style={styles.link}>
        <Text style={styles.linkText}>最初からやり直す</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    centerContainer: { flex: 1, padding: 20, gap: 12, justifyContent: "center" },
    setupContainer: { flexGrow: 1, padding: 20, gap: 12, justifyContent: "center" },
    playContainer: { flex: 1, padding: 20, gap: 12 },
    resultContainer: { padding: 20, gap: 12, paddingBottom: 32 },
    progressRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    progress: { fontSize: 13, fontWeight: "700", color: c.body },
    progressSub: { fontSize: 13, color: c.sub },
    instruction: { fontSize: 14, fontWeight: "600", color: c.body },
    title: { fontSize: 20, fontWeight: "800", color: c.ink },
    eyebrow: { fontSize: 13, color: c.sub, fontWeight: "700", textAlign: "center" },
    winnerName: { fontSize: 26, fontWeight: "800", textAlign: "center", marginBottom: 8, color: c.ink },
    body: { fontSize: 13, color: c.sub },
    sectionLabel: { fontSize: 13, fontWeight: "700", color: c.body, marginTop: 8 },
    limitSection: { gap: 8 },
    limitRow: { flexDirection: "row", gap: 10 },
    limitOption: {
      flex: 1,
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      borderWidth: 1.5,
      borderColor: c.border,
      borderRadius: 14,
      backgroundColor: c.surface,
    },
    limitOptionSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    limitOptionLabel: { fontSize: 15, fontWeight: "800", color: c.sub },
    limitOptionLabelSelected: { color: c.primaryDark },
    variantCard: {
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
      gap: 4,
    },
    variantCardSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    variantLabel: { fontSize: 16, fontWeight: "700", color: c.ink },
    variantLabelSelected: { color: c.primaryDark },
    variantDescription: { fontSize: 13, color: c.sub },
    stepperRow: { flexDirection: "row", alignItems: "center", gap: 16 },
    stepperButton: {
      width: 44,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    stepperDisabled: { opacity: 0.4 },
    stepperButtonText: { fontSize: 20, fontWeight: "700", color: c.body },
    stepperValue: { fontSize: 18, fontWeight: "800", minWidth: 48, textAlign: "center", color: c.ink },
    list: { flex: 1 },
    listContent: { gap: 8, paddingBottom: 8 },
    candidateRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    candidateRowHof: { ...hofSurface(c) },
    candidateRowSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    candidateThumb: { width: 44, height: 44, borderRadius: 10, backgroundColor: c.surfaceAlt },
    candidateBody: { flex: 1, gap: 2 },
    candidateTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
    candidateName: { fontSize: 15, fontWeight: "700", flexShrink: 1, color: c.ink },
    candidateMeta: { fontSize: 12, color: c.sub },
    rankBadge: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: c.primary,
      alignItems: "center",
      justifyContent: "center",
    },
    rankBadgeText: { fontSize: 13, fontWeight: "800", color: c.onPrimary },
    tallyText: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    actions: { gap: 10 },
    giveBack: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
    link: { alignSelf: "center", minHeight: 48, justifyContent: "center", paddingHorizontal: 8 },
    linkText: { fontSize: 14, fontWeight: "600", color: c.sub },
  }),
);
