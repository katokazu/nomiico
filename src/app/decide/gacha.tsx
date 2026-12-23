import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { DECISION_PREFILTER_LIMIT } from "@/config/scoring";
import { localSqliteRepository } from "@/data/sqlite";
import {
  describeCandidateFilter,
  normalizeCandidateFilter,
  parseCandidateFilterParam,
} from "@/domain/candidateFilterCriteria";
import { GACHA_MULTI_PICK_COUNT } from "@/domain/decisionEngine";
import {
  currentRound,
  exclude,
  reroll,
  rerollBlock,
  restoreExcluded,
  showRound,
  startRounds,
  toggleKeep,
  type GachaRounds,
} from "@/domain/gachaRounds";
import type { CandidateFilter, GachaDrawMode, Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { buildSuggestionReasons, scoreCandidates, type ScoredRestaurant } from "@/domain/scoring";
import { takeGachaRequest, type GachaRequest } from "@/state/gachaRequestStore";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { CandidateFilterForm } from "@/ui/CandidateFilterForm";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RatingSummaryRows, StatusIcons } from "@/ui/RestaurantIndicators";
import { RestaurantShareSheet } from "@/ui/RestaurantShareSheet";
import { RouletteSpinner } from "@/ui/RouletteSpinner";
import { TagChip } from "@/ui/TagChip";
import { colors, hofSurface, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useListContext } from "@/ui/useListContext";

/**
 * ガチャモード (docs/specs/decide-flow.md #モード1-ガチャ、docs/specs/choice-and-visit.md G1〜G7)。
 *
 * 条件(すべて任意)で母集合を絞り、「この条件で回す」でセッション開始+スコア重み付き抽選。
 * 1件モードは1店を、3件モードは非復元抽選で3店を出し、最後はユーザーが決める。
 * 引き直し・前の結果・履歴・キープ・今回だけの除外は同じセッションの中だけで扱う
 * (domain/gachaRounds.ts)。「ここにする」でcomplete→決定画面へ合流する。
 *
 * 検索結果や満席時の選び直しから開いたときは、渡された店の中だけから引く
 * (docs/adr/0016-search-to-decision.md)。
 */

/** 結果が出た直後の誤タップを決定として受け取らない時間。演出を連打で飛ばしたときのため。 */
const REVEAL_GUARD_MS = 400;

interface Game {
  sessionId: string;
  /** 抽選開始時に固定した候補。途中で店を保存・編集しても、同じガチャの中では母集合を変えない。 */
  scored: ScoredRestaurant[];
  drawMode: GachaDrawMode;
}

export default function GachaScreen() {
  const { filter: filterParam, request: requestId } = useLocalSearchParams<{
    filter?: string;
    request?: string;
  }>();
  const [request] = useState(() => takeGachaRequest(requestId));

  // 対象の店を復元できないとき、全店からの抽選に勝手に切り替えない。
  if (requestId && !request) {
    return (
      <View style={styles.lost}>
        <Text style={styles.lostTitle}>対象のお店を引き継げませんでした</Text>
        <Text style={styles.lostBody}>
          アプリを開き直したときなどに起こります。探すタブで、もう一度検索してからお試しください。
        </Text>
        <Button label="探すに戻る" onPress={() => router.dismissTo("/search" as never)} />
      </View>
    );
  }
  return (
    <GachaGame
      request={request}
      initialFilter={request?.filter ?? parseCandidateFilterParam(filterParam)}
    />
  );
}

function GachaGame({
  request,
  initialFilter,
}: {
  request: GachaRequest | null;
  initialFilter: CandidateFilter;
}) {
  const queryClient = useQueryClient();
  const setPreference = useSetPreference();
  const [filter, setFilter] = useState<CandidateFilter>(initialFilter);
  const [drawMode, setDrawMode] = useState<GachaDrawMode>("single");
  const [game, setGame] = useState<Game | null>(null);
  const [rounds, setRounds] = useState<GachaRounds | null>(null);
  // 抽選演出中はtrue。結果(rounds)は先に確定しておき、演出終了で開示する。
  const [spinning, setSpinning] = useState(false);
  const revealedAt = useRef(0);
  const scope = useMemo(
    () =>
      request
        ? { restaurantIds: request.restaurantIds, excludeIds: request.excludeIds }
        : undefined,
    [request],
  );

  const spinMutation = useSingleMutation<Game, { filter: CandidateFilter; drawMode: GachaDrawMode }>({
    mutationFn: async (input) => {
      const session = await localSqliteRepository.decisions.startSession("gacha", input.filter, {
        candidateLimit: DECISION_PREFILTER_LIMIT,
        ...scope,
      });
      // 記録した候補とまったく同じ集合から引く。
      const pool = await localSqliteRepository.restaurants.findByIds(
        session.candidates.map((candidate) => candidate.restaurantId),
      );
      const scored = scoreCandidates(pool, {
        now: new Date(),
        selectedTagIds: input.filter.tagIds,
      });
      return { sessionId: session.id, scored, drawMode: input.drawMode };
    },
    onSuccess: (started, input) => {
      if (started.scored.length === 0) {
        void queryClient.invalidateQueries({ queryKey: ["restaurants"] });
        showToast("条件に合うお店がなくなりました。条件を変えてお試しください");
        return;
      }
      setGame(started);
      setRounds(
        startRounds(started.scored, started.drawMode === "single" ? 1 : GACHA_MULTI_PICK_COUNT),
      );
      // 候補が1つだけなら演出なしで即開示する。
      setSpinning(started.scored.length > 1);
      // 対象を渡されたガチャは、あとから同じ集合を作り直せないので「前回の条件」にしない。
      if (!request) {
        void setPreference("lastGacha", {
          filter: normalizeCandidateFilter(input.filter),
          drawMode: input.drawMode,
        });
      }
    },
    onError: () => showToast("抽選できませんでした。もう一度お試しください"),
  });

  const decideMutation = useSingleMutation<boolean, string>({
    mutationFn: async (restaurantId) => {
      // 履歴に残っている間に、削除・アーカイブ・閉業/休業になっていることがある。
      const latest = await localSqliteRepository.restaurants.findById(restaurantId);
      if (!latest || latest.archived || latest.businessStatus) return false;
      await localSqliteRepository.decisions.complete(game!.sessionId, restaurantId);
      return true;
    },
    onSuccess: (decided, restaurantId) => {
      void queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      void queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      if (!decided) {
        setRounds((current) => current && exclude(current, restaurantId));
        showToast("このお店はいま選べません。ほかのお店を選んでください");
        return;
      }
      router.push({
        pathname: "/decide/result",
        params: { sessionId: game!.sessionId, restaurantId },
      });
    },
    onError: () => showToast("決定を保存できませんでした。もう一度お試しください"),
  });

  const start = (input: { filter: CandidateFilter; drawMode: GachaDrawMode }) => {
    setFilter(input.filter);
    setDrawMode(input.drawMode);
    spinMutation.mutate(input);
  };

  if (game && rounds && spinning) {
    return (
      <RouletteSpinner
        title="抽選中…"
        candidates={game.scored.map((item) => item.restaurant)}
        onDone={() => {
          revealedAt.current = Date.now();
          setSpinning(false);
        }}
      />
    );
  }

  if (game && rounds) {
    return (
      <ResultView
        game={game}
        rounds={rounds}
        deciding={decideMutation.isPending}
        onChange={setRounds}
        onReroll={() => {
          setRounds(reroll(rounds, game.scored));
          setSpinning(true);
        }}
        onDecide={(restaurantId) => {
          if (Date.now() - revealedAt.current < REVEAL_GUARD_MS) return;
          decideMutation.mutate(restaurantId);
        }}
        onBack={() => {
          setGame(null);
          setRounds(null);
        }}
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
      onSubmit={() => spinMutation.mutate({ filter, drawMode })}
      submitting={spinMutation.isPending}
      scope={scope}
      header={
        request ? (
          <RequestNotice request={request} />
        ) : (
          <LastConditions disabled={spinMutation.isPending} onStart={start} />
        )
      }
      aboveSubmit={<PickModeSelector mode={drawMode} onChange={setDrawMode} />}
    />
  );
}

/** どの店の中から引くかの説明。検索したときより減っていれば件数で伝える。 */
function RequestNotice({ request }: { request: GachaRequest }) {
  const { restaurantIds, excludeIds } = request;
  const { data: available } = useQuery({
    queryKey: ["restaurants", "candidates", {}, "count", { restaurantIds, excludeIds }],
    queryFn: () =>
      localSqliteRepository.restaurants.countCandidates({}, { restaurantIds, excludeIds }),
    enabled: !!restaurantIds,
  });

  if (request.source === "retry") {
    return (
      <View style={styles.notice}>
        <Text style={styles.noticeTitle}>別のお店を選びます</Text>
        <Text style={styles.noticeBody}>
          {restaurantIds
            ? "さっきのお店を除いて、同じ候補から選び直します。"
            : "さっきのお店は出ません。条件を選んで決め直せます。"}
        </Text>
      </View>
    );
  }
  const total = restaurantIds?.length ?? 0;
  const missing = available === undefined ? 0 : total - available;
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeTitle}>検索結果の{total}件から選びます</Text>
      {missing > 0 && (
        <Text style={styles.noticeBody}>
          閉業・休業などで抽選できない{missing}件を除いた、{available}件が対象です。
        </Text>
      )}
      <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button">
        <Text style={styles.noticeLink}>検索に戻って条件を変える</Text>
      </Pressable>
    </View>
  );
}

/** 前回の条件と1件/3件の指定で、すぐ引き直す入口 (G5)。除外とキープは引き継がない。 */
function LastConditions({
  disabled,
  onStart,
}: {
  disabled: boolean;
  onStart: (input: { filter: CandidateFilter; drawMode: GachaDrawMode }) => void;
}) {
  const last = usePreferences()?.lastGacha;
  const { activeList } = useListContext();
  const { data: labels } = useQuery({
    queryKey: ["tags", "genres-areas-tags"],
    queryFn: async () => {
      const [tags, genres, areas] = await Promise.all([
        localSqliteRepository.tags.listTags(),
        localSqliteRepository.genres.listGenres(),
        localSqliteRepository.areas.listAreas(),
      ]);
      return { tags, genres, areas };
    },
    enabled: !!last,
    // ラベルの追加・削除は別のキーを更新するため、開くたびに引き直す。
    staleTime: 0,
  });
  if (!last || !labels) return null;

  const keep = (ids: string[] | undefined, master: { id: string }[]) =>
    ids?.filter((id) => master.some((item) => item.id === id));
  const filter = normalizeCandidateFilter({
    ...last.filter,
    tagIds: keep(last.filter.tagIds, labels.tags),
    genreIds: keep(last.filter.genreIds, labels.genres),
    areaIds: keep(last.filter.areaIds, labels.areas),
  });
  const countIds = (value: CandidateFilter) =>
    (value.tagIds?.length ?? 0) + (value.genreIds?.length ?? 0) + (value.areaIds?.length ?? 0);
  const lost = countIds(normalizeCandidateFilter(last.filter)) - countIds(filter);
  const start = () => onStart({ filter, drawMode: last.drawMode });

  return (
    <Pressable
      style={({ pressed }) => [styles.last, pressed && { opacity: 0.7 }]}
      disabled={disabled}
      accessibilityRole="button"
      onPress={() => {
        if (lost === 0) {
          start();
          return;
        }
        Alert.alert(
          "前回の条件が一部なくなっています",
          `前回選んだラベルのうち${lost}件は削除されています。残りの条件で引きますか？`,
          [
            { text: "キャンセル", style: "cancel" },
            { text: "残りの条件で引く", onPress: start },
          ],
        );
      }}
    >
      <Ionicons name="refresh" size={20} color={colors.primaryDark} />
      <View style={styles.flex}>
        <Text style={styles.lastTitle}>前回の条件で引く</Text>
        <Text style={styles.lastBody}>
          {[
            describeCandidateFilter(filter, labels),
            last.drawMode === "single" ? "1件おまかせ" : "3件から選ぶ",
            `リスト: ${activeList?.name ?? "すべて"}`,
          ].join("・")}
        </Text>
      </View>
    </Pressable>
  );
}

/** 抽選モード選択。1件=おまかせ即決、3件=候補を引いて最後は自分で選ぶ。 */
function PickModeSelector({
  mode,
  onChange,
}: {
  mode: GachaDrawMode;
  onChange: (mode: GachaDrawMode) => void;
}) {
  const option = (value: GachaDrawMode, icon: string, title: string, caption: string) => {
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

/** 抽選結果。引き直し・キープ・除外・履歴・共有をここにまとめ、決定は各カードから行う。 */
function ResultView({
  game,
  rounds,
  deciding,
  onChange,
  onReroll,
  onDecide,
  onBack,
}: {
  game: Game;
  rounds: GachaRounds;
  deciding: boolean;
  onChange: (rounds: GachaRounds) => void;
  onReroll: () => void;
  onDecide: (restaurantId: string) => void;
  onBack: () => void;
}) {
  const [sheet, setSheet] = useState<"history" | "excluded" | null>(null);
  const [sharing, setSharing] = useState<Restaurant[] | null>(null);
  const byId = useMemo(
    () => new Map(game.scored.map((item) => [item.restaurant.id, item])),
    [game.scored],
  );
  const single = game.drawMode === "single";
  const round = currentRound(rounds);
  const picks = round.ids.flatMap((id) => byId.get(id) ?? []);
  const selectable = picks
    .map((pick) => pick.restaurant)
    .filter((restaurant) => !rounds.excludedIds.includes(restaurant.id));
  const block = rerollBlock(rounds, game.scored);
  const nameOf = (id: string) => byId.get(id)?.restaurant.name ?? "お店";

  return (
    <>
      <ScrollView style={styles.flex} contentContainerStyle={styles.resultContainer}>
        {picks.length > 1 && (
          <Text style={styles.resultLead}>この{picks.length}店から選んでください</Text>
        )}
        {picks.map((pick) => {
          const { id } = pick.restaurant;
          return (
            <ResultCard
              key={id}
              pick={pick}
              large={single}
              kept={round.keptIds.includes(id)}
              excluded={rounds.excludedIds.includes(id)}
              deciding={deciding}
              onDecide={() => onDecide(id)}
              onToggleKeep={single ? undefined : () => onChange(toggleKeep(rounds, id))}
              onToggleExclude={() =>
                onChange(
                  rounds.excludedIds.includes(id)
                    ? restoreExcluded(rounds, id)
                    : exclude(rounds, id),
                )
              }
            />
          );
        })}

        <View style={styles.resultActions}>
          <Button
            label={
              round.keptIds.length > 0 && block !== "allKept"
                ? `残り${round.ids.length - round.keptIds.length}店を引き直す`
                : "もう一回"
            }
            icon="refresh"
            variant="secondary"
            onPress={onReroll}
            disabled={!!block || deciding}
          />
          {block && (
            <Text style={styles.blockReason}>
              {block === "allKept"
                ? "すべてキープしています。引き直すお店のキープを外してください。"
                : rounds.excludedIds.length > 0
                  ? "ほかに引けるお店がありません。除外を解除するか、条件を変えてください。"
                  : "この条件で引けるお店は、これで全部です。"}
            </Text>
          )}
          <Button
            label={single ? "このお店を共有" : "この候補を共有"}
            icon="share-outline"
            variant="secondary"
            onPress={() => setSharing(selectable)}
            disabled={selectable.length === 0 || deciding}
          />
          <View style={styles.links}>
            {round.from !== undefined && (
              <LinkButton label="前の結果" onPress={() => onChange(showRound(rounds, round.from!))} />
            )}
            {rounds.rounds.length > 1 && (
              <LinkButton
                label={`今回の履歴 ${rounds.rounds.length}`}
                onPress={() => setSheet("history")}
              />
            )}
            {rounds.excludedIds.length > 0 && (
              <LinkButton
                label={`除外中 ${rounds.excludedIds.length}`}
                onPress={() => setSheet("excluded")}
              />
            )}
            <LinkButton label="条件を選び直す" onPress={onBack} />
          </View>
        </View>
      </ScrollView>

      <BottomSheet
        visible={sheet === "history"}
        title="今回の抽選履歴"
        onClose={() => setSheet(null)}
      >
        {rounds.rounds
          .map((item, index) => ({ item, index }))
          .reverse()
          .map(({ item, index }) => (
            <Pressable
              key={index}
              style={[styles.sheetRow, index === rounds.current && styles.sheetRowOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: index === rounds.current }}
              onPress={() => {
                onChange(showRound(rounds, index));
                setSheet(null);
              }}
            >
              <Text style={styles.sheetLabel}>
                {index + 1}回目{index === rounds.current ? "(表示中)" : ""}
              </Text>
              <Text style={styles.sheetText}>
                {item.ids
                  .map((id) =>
                    rounds.excludedIds.includes(id) ? `${nameOf(id)}(除外中)` : nameOf(id),
                  )
                  .join("、")}
              </Text>
            </Pressable>
          ))}
      </BottomSheet>

      <BottomSheet
        visible={sheet === "excluded" && rounds.excludedIds.length > 0}
        title="今回だけ除外しているお店"
        onClose={() => setSheet(null)}
      >
        {rounds.excludedIds.map((id) => (
          <View key={id} style={[styles.sheetRow, styles.excludedRow]}>
            <Text style={[styles.sheetText, styles.flex]}>{nameOf(id)}</Text>
            <LinkButton label="解除" onPress={() => onChange(restoreExcluded(rounds, id))} />
          </View>
        ))}
      </BottomSheet>

      {sharing && (
        <RestaurantShareSheet
          context="candidates"
          restaurants={sharing}
          onClose={() => setSharing(null)}
        />
      )}
    </>
  );
}

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={styles.link} accessibilityRole="button">
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/**
 * 抽選結果のカード。タップで表示専用の店舗プレビューを開く。
 * 1件モード(large)では、寄与上位要素の理由文とタグも見せる(docs/specs/scoring.md #提案理由の生成)。
 */
function ResultCard({
  pick,
  large,
  kept,
  excluded,
  deciding,
  onDecide,
  onToggleKeep,
  onToggleExclude,
}: {
  pick: ScoredRestaurant;
  large: boolean;
  kept: boolean;
  excluded: boolean;
  deciding: boolean;
  onDecide: () => void;
  onToggleKeep?: () => void;
  onToggleExclude: () => void;
}) {
  const restaurant = pick.restaurant;
  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");
  const reasons = large ? buildSuggestionReasons(pick, new Date()) : [];

  return (
    <Pressable
      style={[styles.card, restaurant.hallOfFame && styles.cardHof, kept && styles.cardKept]}
      onPress={() =>
        router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurant.id } })
      }
    >
      <View style={excluded && styles.dimmed}>
        <RestaurantImage
          uri={restaurant.thumbnailUrl}
          style={large ? styles.cardImage : styles.cardImageSmall}
          iconSize={44}
        />
      </View>
      <View style={styles.cardBody}>
        <RatingSummaryRows restaurant={restaurant} />
        <View style={styles.cardTitleLine}>
          <Text style={large ? styles.cardName : styles.cardNameSmall}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} size={large ? 18 : 16} />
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
        {large && restaurant.tags.length > 0 && (
          <View style={styles.tags}>
            {restaurant.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} size="sm" />
            ))}
          </View>
        )}
        {excluded ? (
          <Text style={styles.excludedText}>今回は除外しています</Text>
        ) : (
          <Button label="ここにする" onPress={onDecide} disabled={deciding} />
        )}
        <View style={styles.cardTools}>
          {onToggleKeep && !excluded && (
            <Pressable
              style={[styles.keep, kept && styles.keepOn]}
              onPress={onToggleKeep}
              hitSlop={4}
              accessibilityRole="switch"
              accessibilityState={{ checked: kept }}
              accessibilityLabel={`${restaurant.name}をキープ`}
            >
              <Ionicons
                name={kept ? "lock-closed" : "lock-open-outline"}
                size={16}
                color={kept ? colors.primaryDark : colors.sub}
              />
              <Text style={[styles.keepLabel, kept && styles.keepLabelOn]}>
                {kept ? "キープ中" : "キープ"}
              </Text>
            </Pressable>
          )}
          <LinkButton
            label={excluded ? "除外を解除" : "今回は除外"}
            onPress={onToggleExclude}
          />
        </View>
      </View>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    lost: { flex: 1, padding: 20, gap: 14, justifyContent: "center" },
    lostTitle: { fontSize: 18, fontWeight: "800", color: c.ink, textAlign: "center" },
    lostBody: { fontSize: 14, color: c.sub, lineHeight: 21, textAlign: "center" },
    notice: { gap: 6, padding: 14, borderRadius: 12, backgroundColor: c.primarySoft },
    noticeTitle: { fontSize: 15, fontWeight: "800", color: c.primaryDark },
    noticeBody: { fontSize: 13, color: c.body, lineHeight: 19 },
    noticeLink: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    last: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
    },
    lastTitle: { fontSize: 15, fontWeight: "800", color: c.primaryDark },
    lastBody: { fontSize: 12, color: c.sub, lineHeight: 18, marginTop: 2 },
    // 1件のときは中央に、3件で画面を超えるときはスクロールさせる。
    resultContainer: { flexGrow: 1, padding: 20, gap: 14, justifyContent: "center" },
    resultLead: { fontSize: 15, fontWeight: "800", textAlign: "center", color: c.ink },
    card: {
      backgroundColor: c.surface,
      borderRadius: 18,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 4,
    },
    cardHof: { ...hofSurface(c) },
    cardKept: { borderWidth: 2, borderColor: c.primary },
    dimmed: { opacity: 0.4 },
    cardImage: { height: 150, width: "100%" },
    cardImageSmall: { height: 110, width: "100%" },
    cardBody: { padding: 16, gap: 8 },
    cardTitleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardName: { fontSize: 24, fontWeight: "800", flexShrink: 1, color: c.ink },
    cardNameSmall: { fontSize: 19, fontWeight: "800", flexShrink: 1, color: c.ink },
    cardMeta: { fontSize: 13, color: c.sub },
    reasons: { marginTop: 4, gap: 2 },
    reason: { fontSize: 13, color: c.body },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
    excludedText: { fontSize: 14, fontWeight: "700", color: c.sub, paddingVertical: 8 },
    cardTools: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8,
    },
    keep: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
    },
    keepOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    keepLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    keepLabelOn: { color: c.primaryDark },
    resultActions: { gap: 10 },
    blockReason: { fontSize: 13, color: c.sub, textAlign: "center", lineHeight: 19 },
    links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 12 },
    link: { minHeight: 40, justifyContent: "center", paddingHorizontal: 6 },
    linkText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    sheetRow: { gap: 4, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border },
    sheetRowOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    sheetLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
    sheetText: { fontSize: 14, color: c.ink, lineHeight: 20 },
    excludedRow: { flexDirection: "row", alignItems: "center", gap: 10 },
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
  }),
);
