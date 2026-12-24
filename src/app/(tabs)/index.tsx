import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { DECISION_PREFILTER_LIMIT } from "@/config/scoring";
import { localSqliteRepository } from "@/data/sqlite";
import { resolveHomeLayout, type HomeSectionId } from "@/domain/homeLayout";
import type { Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import type { ScoredRestaurant } from "@/domain/scoring";
import { isSameLocalDay, pickTodaysOne } from "@/domain/todayPick";
import { markUsable } from "@/services/startup";
import { completeDecision, refreshDecisionQueries } from "@/state/decisionQueries";
import { usePreferences } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { BackupReminderCard } from "@/ui/BackupReminderCard";
import { Button } from "@/ui/Button";
import { formatDate } from "@/ui/dateLabels";
import { HomeDrafts, HomeRestaurantRow, HomeShortcuts } from "@/ui/HomeSections";
import { ActiveListEmptyNotice } from "@/ui/ListSwitcher";
import { LoadError } from "@/ui/LoadError";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { RestaurantRegistrationActions } from "@/ui/RestaurantRegistrationActions";
import { Skeleton } from "@/ui/Skeleton";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";
import { useStackedLayout } from "@/ui/useStackedLayout";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { colors, hofSurface, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useListContext } from "@/ui/useListContext";

/** スキップの直後、決定の押下を受け取らない時間。 */
const SKIP_GUARD_MS = 400;

/**
 * ホーム「今日の一店」(docs/adr/0006-home-as-daily-pick.md, docs/specs/home-and-decision-ux.md #ホーム)。
 *
 * 保存済み・未アーカイブの母数(訪問済み含む。f_noveltyで減点)から日付シードの
 * 重み付き抽選で1店を提示する。スキップはlast_suggested_atを更新して即差し替え、
 * トーストで取り消せる。未記録の決定が前日以前にあれば記録うながしバナーを出す。
 */

const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

export default function HomeScreen() {
  const queryClient = useQueryClient();
  // いま選んでいるリストの店から抽選する(絞り込みは Repository 側、docs/specs/lists.md)。
  const { activeList } = useListContext();
  const listKey = activeList?.id ?? "all";
  const preferences = usePreferences();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTopOnTabPress((animated) => scrollRef.current?.scrollTo({ y: 0, animated }));
  // スキップで別の店に替わった直後の連打を、決定として受け取らない (VIEW08)。
  const skippedAt = useRef(0);
  const stacked = useStackedLayout();

  const { data: pool, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", "today-pool", listKey],
    // 条件なし=訪問済みも含む未アーカイブ店舗。数千件規模でも重くならないよう、
    // DB側の概算優先順で候補プールを絞ってからJSスコアリングする。
    queryFn: () =>
      localSqliteRepository.restaurants.pickCandidates(
        {},
        { limit: DECISION_PREFILTER_LIMIT, orderBy: "decisionPrefilter" },
      ),
  });
  const { data: totalCandidateCount } = useQuery({
    queryKey: ["restaurants", "today-pool", "count", listKey],
    queryFn: () => localSqliteRepository.restaurants.countCandidates({}),
  });

  // 今日の一店を選び終えた(または読めなかった)ところを、操作できるようになった時点とする。
  useEffect(() => {
    if (!isLoading) markUsable();
  }, [isLoading]);

  const result = useMemo(
    () => (pool ? pickTodaysOne(pool, new Date(), activeList?.id) : undefined),
    [pool, activeList?.id],
  );

  const invalidateRestaurants = () => queryClient.invalidateQueries({ queryKey: ["restaurants"] });

  const skipMutation = useSingleMutation<void, Restaurant>({
    mutationFn: async (restaurant) => {
      await localSqliteRepository.restaurants.update(restaurant.id, {
        lastSuggestedAt: new Date().toISOString(),
      });
    },
    onSuccess: (_result, restaurant) => {
      skippedAt.current = Date.now();
      void invalidateRestaurants();
      showToast(`「${restaurant.name}」はまた今度。当面出にくくなります`, [
        {
          label: "取り消す",
          onPress: () => {
            // undefinedを明示的に渡すとlast_suggested_atがNULLへ戻る(restaurantRepository.update)。
            localSqliteRepository.restaurants
              .update(restaurant.id, { lastSuggestedAt: restaurant.lastSuggestedAt })
              .then(invalidateRestaurants)
              .catch(() => showToast("元に戻せませんでした"));
          },
        },
      ]);
    },
    onError: () => showToast("スキップできませんでした。もう一度お試しください"),
  });

  const decideMutation = useSingleMutation<string, Restaurant>({
    mutationFn: async (restaurant) => {
      // 今日の一店の即決もDecisionSessionとして記録する
      // (docs/specs/home-and-decision-ux.md #機能要件)。抽選ロジックが同型のgachaを使う。
      const session = await localSqliteRepository.decisions.startSession("gacha", {}, {
        candidateLimit: DECISION_PREFILTER_LIMIT,
        origin: "today",
      });
      return completeDecision(session.id, restaurant.id);
    },
    onSuccess: (sessionId, restaurant) => {
      refreshDecisionQueries(queryClient);
      router.push({
        pathname: "/decide/result",
        params: { sessionId, restaurantId: restaurant.id },
      });
    },
    onError: () => showToast("決定を保存できませんでした。もう一度お試しください"),
  });

  const poolCount =
    totalCandidateCount ?? (result && result.kind !== "empty" ? result.poolCount : 0);

  // 並びを読み終えるまでは出さない。隠した項目が一瞬見えるのを防ぐ。
  const sections = preferences
    ? resolveHomeLayout(preferences.homeLayout).filter(({ visible }) => visible)
    : [];
  const showsToday = sections.some(({ id }) => id === "today");
  const last = sections.at(-1)?.id;

  const renderSection = (id: HomeSectionId) => {
    switch (id) {
      case "today":
        return (
          <>
            {isLoading && <Skeleton kind="hero" />}
            {isError && !pool && <LoadError onRetry={() => void refetch()} />}

            {!isLoading && result?.kind === "empty" &&
              (activeList ? (
                <ActiveListEmptyNotice
                  message={`「${activeList.name}」にはまだ店がありません。お店の詳細や探すタブの「まとめてリストに追加」から入れられます。`}
                />
              ) : (
                <ColdStartCard />
              ))}
            {!isLoading && result?.kind === "exhausted" && <ExhaustedCard />}
            {!isLoading && result?.kind === "picked" && (
              <HeroCard
                pick={result.pick}
                deciding={decideMutation.isPending}
                onDecide={() => {
                  if (Date.now() - skippedAt.current < SKIP_GUARD_MS) return;
                  decideMutation.mutate(result.pick.restaurant);
                }}
                onSkip={() => skipMutation.mutate(result.pick.restaurant)}
              />
            )}
          </>
        );
      case "shortcuts":
        return <HomeShortcuts listName={activeList?.name} />;
      case "modes":
        return (
          <View style={[styles.modes, last === "modes" && styles.bottom]}>
            <Text style={styles.modesLabel}>気分で選ぶ</Text>
            <View style={[styles.modeButtons, stacked && styles.stacked]}>
              <ModeButton
                icon="dice"
                label="ガチャ"
                caption="運にまかせる"
                accent={colors.gacha}
                onPress={() => router.push("/decide/gacha")}
              />
              <ModeButton
                icon="swap-horizontal"
                label="スワイプ"
                caption="直感で絞る"
                accent={colors.swipe}
                onPress={() => router.push("/decide/swipe")}
              />
              <ModeButton
                icon="people"
                label="みんなで"
                caption="全員で決める"
                accent={colors.together}
                onPress={() => router.push("/decide/together")}
              />
            </View>
          </View>
        );
      case "register":
        return <RestaurantRegistrationActions title="お店を登録" />;
      case "drafts":
        return <HomeDrafts />;
      default:
        return <HomeRestaurantRow kind={id} listKey={listKey} />;
    }
  };

  return (
    <View style={styles.screen}>
      {/* 内容が縦に収まらない場合(バナー+ヒーロー+モード)に見切れないようスクロール可能にする。
          収まる場合、末尾の「気分で選ぶ」は marginTop:auto で下端に留める。 */}
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.date}>{formatToday(new Date())}</Text>
            <Text style={styles.title}>{showsToday ? "今日の一店" : "どこに行く？"}</Text>
          </View>
          {showsToday && poolCount > 0 && <Text style={styles.pool}>{poolCount}店から抽選</Text>}
        </View>

        <RecordPromptBanner />
        <BackupReminderCard />

        {sections.map(({ id }) => (
          <Fragment key={id}>{renderSection(id)}</Fragment>
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * 決定モードへの入口。モード別アクセント色のアイコンバブルを載せた大型タイルを
 * 画面幅いっぱいに均等配置し、押下時は沈み込むフィードバックを付ける。
 */
function ModeButton({
  icon,
  label,
  caption,
  accent,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  caption: string;
  accent: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.modeButton,
        pressed && { backgroundColor: `${accent}14`, transform: [{ scale: 0.96 }] },
      ]}
      onPress={onPress}
    >
      <View style={[styles.modeIconBubble, { backgroundColor: `${accent}1A` }]}>
        <Ionicons name={icon} size={24} color={accent} />
      </View>
      <Text style={styles.modeButtonLabel}>{label}</Text>
      <Text style={styles.modeButtonCaption}>{caption}</Text>
    </Pressable>
  );
}

/**
 * 記録うながしバナー (docs/specs/home-and-decision-ux.md #記録うながし、docs/specs/choice-and-visit.md V10)。
 * 決定済み・未記録のセッションのうち、当日決定分は出さない(後日開いたときに促す)。
 * 「行った！」は決定日だけの記録を作り、写真や感想は後から足せる。✕は回答とみなさず、
 * アプリを閉じるまで隠すだけにする。
 */
function RecordPromptBanner() {
  const queryClient = useQueryClient();
  const [hiddenId, setHiddenId] = useState<string | null>(null);

  const { data: session } = useQuery({
    queryKey: ["pendingRecordPrompt"],
    queryFn: () => localSqliteRepository.visits.findPendingRecordPrompt(),
  });

  const refresh = () => {
    refreshVisitQueries(queryClient);
    for (const key of ["restaurants", "pendingRecordPrompt"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const recordMutation = useSingleMutation<
    { visitId: string; created: boolean; before: Restaurant },
    { sessionId: string; restaurant: Restaurant }
  >({
    mutationFn: ({ sessionId, restaurant }) =>
      localSqliteRepository.transaction(async () => {
        const before = await localSqliteRepository.restaurants.findById(restaurant.id);
        const { visit, created } =
          await localSqliteRepository.visits.recordDecidedVisit(sessionId);
        return { visitId: visit.id, created, before: before ?? restaurant };
      }),
    onSuccess: ({ visitId, created, before }, { restaurant }) => {
      refresh();
      const edit = {
        label: "編集",
        onPress: () =>
          router.push({ pathname: "/visit-form" as never, params: { visitId } }),
      };
      if (!created) {
        showToast("この決定はもう記録されています", [edit]);
        return;
      }
      const undo = {
        label: "取り消す",
        onPress: () => {
          localSqliteRepository
            .transaction(() => localSqliteRepository.visits.undoRecordedVisit(visitId, before))
            .then(refresh)
            .catch(() => showToast("取り消せませんでした。記録タブから削除できます"));
        },
      };
      showToast(`「${restaurant.name}」に行った記録を付けました`, [edit, undo]);
    },
    onError: () => showToast("記録できませんでした。もう一度お試しください"),
  });

  const dismissMutation = useSingleMutation<void, string>({
    mutationFn: (sessionId) => localSqliteRepository.decisions.dismissRecordPrompt(sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] }),
    onError: () => showToast("保存できませんでした。もう一度お試しください"),
  });

  const restaurantId = session?.decidedRestaurantId;
  const show =
    !!session &&
    session.id !== hiddenId &&
    !!restaurantId &&
    !!session.completedAt &&
    !isSameLocalDay(session.completedAt, new Date());

  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: show,
  });

  if (!show || !restaurant) {
    return null;
  }

  const days = localDaysAgo(session.completedAt!);
  const busy = recordMutation.isPending || dismissMutation.isPending;
  return (
    <View style={styles.banner}>
      <View style={styles.bannerHead}>
        <Text style={styles.bannerText} numberOfLines={2}>
          {days === 1 ? "昨日" : formatDate(session.completedAt!)}、{restaurant.name}に行った？
        </Text>
        <Pressable
          hitSlop={12}
          onPress={() => setHiddenId(session.id)}
          accessibilityRole="button"
          accessibilityLabel="あとで答える"
        >
          <Ionicons name="close" size={18} color={colors.goldDeep} />
        </Pressable>
      </View>
      <View style={styles.bannerActions}>
        <Pressable
          style={[styles.bannerButton, styles.bannerButtonMain]}
          disabled={busy}
          onPress={() => recordMutation.mutate({ sessionId: session.id, restaurant })}
          accessibilityRole="button"
        >
          <Text style={[styles.bannerLabel, styles.bannerLabelMain]}>行った！</Text>
        </Pressable>
        <Pressable
          style={styles.bannerButton}
          disabled={busy}
          onPress={() => dismissMutation.mutate(session.id)}
          accessibilityRole="button"
        >
          <Text style={styles.bannerLabel}>行かなかった</Text>
        </Pressable>
        <Pressable
          style={styles.bannerButton}
          disabled={busy}
          onPress={() =>
            router.push({
              pathname: "/visit-form" as never,
              params: { restaurantId: restaurant.id, sessionId: session.id },
            })
          }
          accessibilityRole="button"
        >
          <Text style={styles.bannerLabel}>詳しく記録する</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** 抽選された1店のヒーローカード。表示はアプリ内にあるデータのみ(推論文なし)。 */
function HeroCard({
  pick,
  deciding,
  onDecide,
  onSkip,
}: {
  pick: ScoredRestaurant;
  deciding: boolean;
  onDecide: () => void;
  onSkip: () => void;
}) {
  const stacked = useStackedLayout();
  const restaurant = pick.restaurant;
  const areaText = [restaurant.areas.map((a) => a.name).join(" / "), restaurant.nearestStation]
    .filter(Boolean)
    .join(" / ");

  const facts: [string, ReactNode][] = [];
  if (restaurant.genres.length > 0)
    facts.push(["ジャンル", restaurant.genres.map((g) => g.name).join(" / ")]);
  if (areaText) facts.push(["エリア", areaText]);
  if (restaurant.priceRange) facts.push(["予算", priceRangeLabel(restaurant.priceRange)!]);
  if (restaurant.favorite) {
    facts.push([
      "お気に入り",
      <Ionicons key="favorite" name="heart" size={14} color={colors.heart} />,
    ]);
  }
  const savedDays = localDaysAgo(restaurant.createdAt);
  facts.push(["保存してから", savedDays === 0 ? "今日" : `${savedDays}日`]);
  facts.push([
    "前回の提案",
    restaurant.lastSuggestedAt ? lastSuggestedLabel(restaurant.lastSuggestedAt) : "まだなし",
  ]);

  const desireBadge = (
    <View style={styles.heroBadge}>
      <Text style={styles.heroBadgeLabel}>行きたい度 {restaurant.desireLevel}</Text>
      <StarRating value={restaurant.desireLevel} size={13} symbol="walk" />
    </View>
  );

  return (
    // カードタップで店舗詳細へ。CTA(ここにする/スキップ)は子のPressableが先に受ける。
    <Pressable
      style={[styles.hero, restaurant.hallOfFame && styles.heroHof]}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })}
    >
      <View>
        <RestaurantCover restaurant={restaurant} style={styles.heroImage} iconSize={44} />
        <View style={styles.heroOverlay}>
          {desireBadge}
          <Text style={styles.heroName}>{restaurant.name}</Text>
          {restaurant.genres.length > 0 && !restaurant.thumbnailUrl && (
            <Text style={styles.heroGenre}>{restaurant.genres.map((g) => g.name).join(" / ")}</Text>
          )}
        </View>
      </View>
      <View style={styles.heroBody}>
        {facts.map(([key, value]) => (
          <View key={key} style={styles.factRow}>
            <Text style={styles.factKey}>{key}</Text>
            {typeof value === "string" ? <Text style={styles.factValue}>{value}</Text> : value}
          </View>
        ))}
        {restaurant.tags.length > 0 && (
          <View style={styles.tags}>
            {restaurant.tags.map((tag) => (
              <TagChip key={tag.id} tag={tag} size="sm" />
            ))}
          </View>
        )}
        <View style={[styles.cta, stacked && styles.stacked]}>
          <View style={!stacked && styles.ctaMain}>
            <Button label="今日はここにする" onPress={onDecide} disabled={deciding} />
          </View>
          <Button label="スキップ" variant="secondary" onPress={onSkip} />
        </View>
      </View>
    </Pressable>
  );
}

/** コールドスタート(保存ゼロ)。最初の保存へ短く案内する。 */
function ColdStartCard() {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>まだ保存がありません</Text>
      <Text style={styles.cardBody}>
        お店を保存すると、ここに今日行くべき一店が抽選で表示されます。
        共有シートからのURL保存、写真、手入力で始められます。
      </Text>
      <RestaurantRegistrationActions />
    </View>
  );
}

/** 当日の母数をスキップし尽くしたときの着地 (docs/specs/home-and-decision-ux.md #機能要件)。 */
function ExhaustedCard() {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>今日の候補はひと通り見ました</Text>
      <Text style={styles.cardBody}>
        下の「気分で選ぶ」から決め直すか、新しいお店を保存しましょう。
      </Text>
      <RestaurantRegistrationActions />
    </View>
  );
}

function formatToday(now: Date): string {
  return `${now.getMonth() + 1}月${now.getDate()}日 (${WEEKDAY_LABELS[now.getDay()]})`;
}

/** ローカル暦日の差(昨日夜→今朝を1日と数える)。 */
function localDaysAgo(iso: string): number {
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = startOfDay(new Date()) - startOfDay(new Date(iso));
  return Math.max(0, Math.round(diff / (1000 * 60 * 60 * 24)));
}

function lastSuggestedLabel(iso: string): string {
  const days = localDaysAgo(iso);
  if (days === 0) return "今日";
  if (days === 1) return "昨日";
  return `${days}日前`;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    // flexGrow:1 で内容が短いときは画面を満たし(modesが下端に張り付く)、
    // 長いときはスクロールする。
    container: { flexGrow: 1, padding: 20, gap: 14 },
    header: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
      justifyContent: "space-between",
      alignItems: "flex-end",
    },
    date: { fontSize: 12, color: c.faint, fontWeight: "700" },
    title: { fontSize: 22, fontWeight: "800", marginTop: 2, color: c.ink },
    pool: {
      fontSize: 12,
      color: c.primaryDark,
      backgroundColor: c.primarySoft,
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 999,
      fontWeight: "700",
      overflow: "hidden",
    },
    banner: {
      gap: 10,
      backgroundColor: c.goldSoft,
      borderRadius: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    bannerHead: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    bannerText: { flex: 1, fontSize: 15, fontWeight: "700", color: c.goldDeep, lineHeight: 21 },
    bannerActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    bannerButton: { minHeight: 40, justifyContent: "center", paddingHorizontal: 12, borderRadius: 999 },
    bannerButtonMain: { backgroundColor: c.goldDeep, paddingHorizontal: 18 },
    bannerLabel: { fontSize: 14, fontWeight: "700", color: c.goldDeep },
    bannerLabelMain: { color: c.goldSoft },
    hero: {
      backgroundColor: c.surface,
      borderRadius: 20,
      // 枠線の有無が切り替わると、Android で中身が描かれなくなることがあるため、幅は殿堂入りと揃える。
      borderWidth: 1,
      borderColor: c.surface,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    heroHof: { ...hofSurface(c) },
    // 文字の側で高さを決め、大きな文字や長い店名でも切らない。写真はその後ろに敷く。
    heroImage: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
    heroOverlay: {
      minHeight: 150,
      justifyContent: "flex-end",
      padding: 14,
      backgroundColor: "rgba(0,0,0,0.30)",
    },
    heroBadge: {
      alignSelf: "flex-start",
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: "rgba(0,0,0,0.35)",
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 999,
      overflow: "hidden",
      marginBottom: 6,
    },
    // ヒーロー画像の暗いオーバーレイ上の文字はモード非依存で明色固定。
    heroBadgeLabel: { fontSize: 12, fontWeight: "700", color: "#FDE68A" },
    heroName: { fontSize: 24, fontWeight: "800", color: "#FFFFFF" },
    heroGenre: { fontSize: 13, color: "rgba(255,255,255,0.85)" },
    heroBody: { padding: 16, gap: 10 },
    factRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
    factKey: { fontSize: 13, color: c.faint },
    factValue: {
      fontSize: 14,
      fontWeight: "700",
      flexShrink: 1,
      textAlign: "right",
      color: c.ink,
    },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
    cta: { flexDirection: "row", gap: 8, marginTop: 4 },
    ctaMain: { flex: 1 },
    card: {
      backgroundColor: c.surface,
      borderRadius: radii.lg,
      padding: 20,
      gap: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    cardTitle: { fontSize: 20, fontWeight: "700", color: c.ink },
    cardBody: { fontSize: 14, color: c.sub, lineHeight: 21 },
    modes: { gap: 8 },
    bottom: { marginTop: "auto" },
    stacked: { flexDirection: "column", alignItems: "stretch" },
    modesLabel: { fontSize: 13, color: c.sub, fontWeight: "600" },
    modeButtons: { flexDirection: "row", gap: 10 },
    modeButton: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingVertical: 14,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      shadowColor: "#3D332C",
      shadowOpacity: 0.08,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 2,
    },
    modeIconBubble: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    modeButtonLabel: { fontSize: 14, fontWeight: "800", color: c.ink },
    modeButtonCaption: { fontSize: 10, fontWeight: "600", color: c.faint },
  }),
);
