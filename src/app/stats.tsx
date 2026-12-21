import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  DORMANT_WANTS_LIMIT,
  MEMORY_HIGHLIGHT_LIMIT,
  TOP_LABELS_LIMIT,
  VISIT_TREND_MONTHS,
} from "@/config/stats";
import { localSqliteRepository } from "@/data/sqlite";
import type {
  LabelVisitCount,
  MemoryHighlight,
  MonthlyVisitCount,
  Restaurant,
  StatsSummary,
} from "@/domain/models";
import { showProUpsell, type ProUpsellReason } from "@/services/entitlement/upsell";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StarRating } from "@/ui/StarRating";
import { cardSurface, colors, hofSurface, themedStyles } from "@/ui/theme";

/**
 * 振り返り・統計ダッシュボード (docs/specs/stats-dashboard.md)。Pro機能。
 *
 * 「思い出の蓄積」と「眠っている行きたいの再浮上」を可視化し、振り返りを次の決定へ戻す。
 * バニティメトリクスにしないため、上から行動につながる順(サマリー→眠っている行きたい→
 * 訪問の推移→よく行く傾向→思い出ハイライト)に並べる。
 *
 * Pro未購入時はサマリーだけ実値を見せ、以降は薄く伏せてロック表示にする
 * (価値をプレビューさせてから訴求する)。
 */

interface StatsData {
  summary: StatsSummary;
  dormant: Restaurant[];
  monthly: MonthlyVisitCount[];
  topGenres: LabelVisitCount[];
  topAreas: LabelVisitCount[];
  highlights: MemoryHighlight[];
}

async function loadStats(): Promise<StatsData> {
  const stats = localSqliteRepository.stats;
  const [summary, dormant, monthly, topGenres, topAreas, highlights] = await Promise.all([
    stats.getSummary(),
    stats.listDormantWants(DORMANT_WANTS_LIMIT),
    stats.listMonthlyVisits(VISIT_TREND_MONTHS),
    stats.listTopGenres(TOP_LABELS_LIMIT),
    stats.listTopAreas(TOP_LABELS_LIMIT),
    stats.listMemoryHighlights(MEMORY_HIGHLIGHT_LIMIT),
  ]);
  return { summary, dormant, monthly, topGenres, topAreas, highlights };
}

export default function StatsScreen() {
  const { data, isLoading } = useQuery({ queryKey: ["stats"], queryFn: loadStats });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;

  if (isLoading || !data) {
    return <View style={styles.center} />;
  }

  // 保存が1件も無いうちは振り返る対象が存在しない。数字を並べず保存へ誘導する。
  if (data.summary.savedCount === 0) {
    return (
      <View style={styles.center}>
        <Ionicons name="bookmark-outline" size={40} color={colors.faint} />
        <Text style={styles.emptyTitle}>まず1軒、保存してみましょう</Text>
        <Text style={styles.emptyBody}>
          保存した行きたいが増えると、ここに振り返りが溜まっていきます。
        </Text>
        <Button
          label="お店を登録する"
          icon="add-circle-outline"
          onPress={() => router.push("/restaurant-form" as never)}
        />
      </View>
    );
  }

  const hasVisits = data.summary.totalVisitCount > 0;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      <SummarySection summary={data.summary} />

      <ProSection
        title="眠っている行きたい"
        icon="moon-outline"
        isPro={isPro}
        upsellReason="stats_dormant"
      >
        <DormantSection restaurants={data.dormant} />
      </ProSection>

      <ProSection
        title="訪問の推移"
        icon="bar-chart-outline"
        isPro={isPro}
        upsellReason="stats_monthly"
      >
        {hasVisits ? <MonthlyTrend months={data.monthly} /> : <FirstVisitEmpty />}
      </ProSection>

      <ProSection
        title="よく行く傾向"
        icon="pie-chart-outline"
        isPro={isPro}
        upsellReason="stats_trend"
      >
        {hasVisits ? (
          <TrendSection genres={data.topGenres} areas={data.topAreas} />
        ) : (
          <FirstVisitEmpty />
        )}
      </ProSection>

      <ProSection
        title="思い出ハイライト"
        icon="images-outline"
        isPro={isPro}
        upsellReason="stats_highlights"
      >
        <HighlightSection highlights={data.highlights} />
      </ProSection>
    </ScrollView>
  );
}

/** KPIカード。Pro未購入でも実値を見せる(振り返りの入口として無料で成立させる)。 */
function SummarySection({ summary }: { summary: StatsSummary }) {
  // 保存0件は上位で弾いているが、割合計算は常にゼロ除算を避ける形で書く。
  const visitedRate =
    summary.savedCount > 0
      ? Math.round((summary.visitedRestaurantCount / summary.savedCount) * 100)
      : 0;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name="sparkles-outline" size={18} color={colors.primary} />
        <Text style={styles.sectionTitle}>これまで</Text>
      </View>
      <View style={styles.kpiGrid}>
        <KpiCard label="行ったお店" value={`${summary.visitedRestaurantCount}`} unit="店" />
        <KpiCard label="訪問した回数" value={`${summary.totalVisitCount}`} unit="回" />
        <KpiCard label="行きたいの在庫" value={`${summary.unvisitedCount}`} unit="店" />
        <KpiCard label="殿堂入り" value={`${summary.hallOfFameCount}`} unit="店" gold />
      </View>
      <Text style={styles.kpiNote}>
        保存した{summary.savedCount}店のうち{summary.visitedRestaurantCount}店に行けました（
        {visitedRate}%）
      </Text>
    </View>
  );
}

function KpiCard({
  label,
  value,
  unit,
  gold = false,
}: {
  label: string;
  value: string;
  unit: string;
  gold?: boolean;
}) {
  return (
    <View style={[styles.kpiCard, gold && styles.kpiCardGold]}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <View style={styles.kpiValueRow}>
        <Text style={[styles.kpiValue, gold && styles.kpiValueGold]}>{value}</Text>
        <Text style={styles.kpiUnit}>{unit}</Text>
      </View>
    </View>
  );
}

/**
 * 眠っている行きたい。このセクションが振り返りを決定へ戻す主眼なので、
 * 一覧の下に決定モードへの導線を必ず置く。
 */
function DormantSection({ restaurants }: { restaurants: Restaurant[] }) {
  if (restaurants.length === 0) {
    return (
      <Text style={styles.sectionEmpty}>
        保存した行きたいには、ぜんぶ行けています。すばらしい。
      </Text>
    );
  }
  return (
    <>
      <View style={styles.rows}>
        {restaurants.map((restaurant) => (
          <Pressable
            key={restaurant.id}
            style={[styles.dormantRow, restaurant.hallOfFame && styles.dormantRowHof]}
            onPress={() =>
              router.push({
                pathname: "/restaurant-preview" as never,
                params: { id: restaurant.id },
              })
            }
          >
            <View style={styles.dormantBody}>
              <Text style={styles.dormantName} numberOfLines={1}>
                {restaurant.name}
              </Text>
              <Text style={styles.dormantMeta}>保存から{daysSince(restaurant.createdAt)}日</Text>
            </View>
            <StarRating value={restaurant.desireLevel} size={13} symbol="walk" />
          </Pressable>
        ))}
      </View>
      <Button
        label="この中から決める"
        icon="dice-outline"
        variant="secondary"
        onPress={() =>
          router.push({
            pathname: "/decide/gacha" as never,
            // 未訪問だけに絞った状態でガチャの条件選択を開く。
            params: { filter: JSON.stringify({ excludeVisited: true }) },
          })
        }
      />
    </>
  );
}

/**
 * 月別の訪問回数。直近月と前月の比較コメントは付けない(ノルマ感を出さない)。
 * 棒はViewの高さで描く(チャートライブラリを足さない)。
 */
function MonthlyTrend({ months }: { months: MonthlyVisitCount[] }) {
  const max = Math.max(...months.map((m) => m.count), 1);
  return (
    <View style={styles.chart}>
      {months.map((bucket) => {
        // 0件は棒なし、1件以上は必ず視認できる高さを確保する。
        const height = bucket.count === 0 ? 0 : Math.max(4, (bucket.count / max) * CHART_HEIGHT);
        return (
          <View key={bucket.month} style={styles.chartColumn}>
            <Text style={styles.chartValue}>{bucket.count > 0 ? bucket.count : ""}</Text>
            <View style={styles.chartTrack}>
              <View style={[styles.chartBar, { height }]} />
            </View>
            <Text style={styles.chartLabel}>{monthShortLabel(bucket.month)}</Text>
          </View>
        );
      })}
    </View>
  );
}

function TrendSection({ genres, areas }: { genres: LabelVisitCount[]; areas: LabelVisitCount[] }) {
  return (
    <View style={styles.trendGroups}>
      <LabelRanking title="ジャンル" items={genres} />
      <LabelRanking title="エリア" items={areas} />
    </View>
  );
}

/** 訪問回数の横棒ランキング。集計元が乏しいときは空状態を出す。 */
function LabelRanking({ title, items }: { title: string; items: LabelVisitCount[] }) {
  const max = Math.max(...items.map((item) => item.count), 1);
  return (
    <View style={styles.trendGroup}>
      <Text style={styles.trendTitle}>{title}</Text>
      {items.length === 0 ? (
        <Text style={styles.sectionEmpty}>まだデータが少なめです。</Text>
      ) : (
        items.map((item) => (
          <View key={item.id} style={styles.trendRow}>
            <Text style={styles.trendName} numberOfLines={1}>
              {item.name}
            </Text>
            <View style={styles.trendTrack}>
              <View
                style={[
                  styles.trendBar,
                  { width: `${(item.count / max) * 100}%` },
                  !!item.color && { backgroundColor: item.color },
                ]}
              />
            </View>
            <Text style={styles.trendCount}>{item.count}</Text>
          </View>
        ))
      )}
    </View>
  );
}

/** 写真付き訪問のグリッド。指標ではなく写真と店名を主役にする。 */
function HighlightSection({ highlights }: { highlights: MemoryHighlight[] }) {
  if (highlights.length === 0) {
    return (
      <Text style={styles.sectionEmpty}>
        訪問記録に写真を足すと、ここに思い出として並びます。
      </Text>
    );
  }
  return (
    <View style={styles.highlightGrid}>
      {highlights.map((highlight) => (
        <Pressable
          key={highlight.visitId}
          style={styles.highlightCell}
          onPress={() =>
            router.push({
              pathname: "/restaurant-preview" as never,
              params: { id: highlight.restaurantId },
            })
          }
        >
          <RestaurantImage
            uri={highlight.photoUri}
            style={styles.highlightImage}
            iconSize={18}
            showLabel={false}
          />
          <Text style={styles.highlightName} numberOfLines={1}>
            {highlight.restaurantName}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** 訪問がまだ0件のセクション用。数字ではなく「行く」への次の一歩を出す。 */
function FirstVisitEmpty() {
  return (
    <View style={styles.firstVisit}>
      <Text style={styles.sectionEmpty}>まだ訪問の記録がありません。</Text>
      <Button
        label="今日の一店を決める"
        icon="dice-outline"
        variant="secondary"
        onPress={() => router.push("/decide/gacha" as never)}
      />
    </View>
  );
}

/**
 * Proゲート付きセクション。未購入でも中身は薄く見せ(価値のプレビュー)、
 * 操作だけを塞いでロック訴求を重ねる。購入するとそのまま実データが使える。
 */
function ProSection({
  title,
  icon,
  isPro,
  upsellReason,
  children,
}: {
  title: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  isPro: boolean;
  upsellReason: ProUpsellReason;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Ionicons name={icon} size={18} color={colors.primary} />
        <Text style={styles.sectionTitle}>{title}</Text>
        {!isPro && (
          <View style={styles.proBadge}>
            <Ionicons name="star" size={11} color={colors.onPrimary} />
            <Text style={styles.proBadgeText}>Pro</Text>
          </View>
        )}
      </View>
      {isPro ? (
        children
      ) : (
        <View style={styles.locked}>
          <View style={styles.lockedBody} pointerEvents="none">
            {children}
          </View>
          <Pressable
            style={styles.lockOverlay}
            onPress={() => showProUpsell(upsellReason)}
          >
            <View style={styles.lockPill}>
              <Ionicons name="lock-closed" size={14} color={colors.primary} />
              <Text style={styles.lockText}>Pro で見る</Text>
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function daysSince(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diff / 86_400_000));
}

/** "YYYY-MM" を軸ラベルへ。1月だけ年が変わったことがわかるよう年を添える。 */
function monthShortLabel(month: string): string {
  const [year, mm] = month.split("-");
  const monthNumber = Number(mm);
  return monthNumber === 1 ? `${year.slice(2)}/1` : `${monthNumber}`;
}

/** 棒グラフの最大高さ(px)。 */
const CHART_HEIGHT = 96;

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 22 },
    center: { flex: 1, padding: 24, justifyContent: "center", alignItems: "center", gap: 14 },
    emptyTitle: { fontSize: 18, fontWeight: "800", color: c.ink, textAlign: "center" },
    emptyBody: { fontSize: 14, color: c.sub, lineHeight: 21, textAlign: "center" },

    section: { gap: 12 },
    sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    sectionTitle: { fontSize: 16, fontWeight: "800", color: c.ink, flex: 1 },
    sectionEmpty: { fontSize: 13, color: c.sub, lineHeight: 20 },

    kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    kpiCard: {
      ...cardSurface(c),
      // 2列。gapの半分を引いて折り返す。
      flexBasis: "47%",
      flexGrow: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      gap: 4,
    },
    kpiCardGold: { ...hofSurface(c) },
    kpiLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
    kpiValueRow: { flexDirection: "row", alignItems: "baseline", gap: 3 },
    kpiValue: { fontSize: 26, fontWeight: "800", color: c.ink },
    kpiValueGold: { color: c.goldDeep },
    kpiUnit: { fontSize: 13, fontWeight: "700", color: c.sub },
    kpiNote: { fontSize: 12, color: c.sub, lineHeight: 18 },

    rows: { gap: 8 },
    dormantRow: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    dormantRowHof: { ...hofSurface(c) },
    dormantBody: { flex: 1, gap: 2 },
    dormantName: { fontSize: 15, fontWeight: "700", color: c.ink },
    dormantMeta: { fontSize: 12, color: c.sub },

    chart: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "flex-end",
      borderRadius: 14,
      paddingHorizontal: 8,
      paddingVertical: 12,
    },
    chartColumn: { flex: 1, alignItems: "center", gap: 3 },
    chartValue: { fontSize: 10, fontWeight: "700", color: c.sub, height: 13 },
    chartTrack: { height: CHART_HEIGHT, justifyContent: "flex-end" },
    chartBar: { width: 12, borderRadius: 3, backgroundColor: c.primary },
    chartLabel: { fontSize: 10, color: c.faint, fontWeight: "700" },

    trendGroups: { gap: 16 },
    trendGroup: { gap: 6 },
    trendTitle: { fontSize: 13, fontWeight: "800", color: c.body },
    trendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    trendName: { fontSize: 13, color: c.ink, width: 92 },
    trendTrack: {
      flex: 1,
      height: 10,
      borderRadius: 5,
      backgroundColor: c.surfaceAlt,
      overflow: "hidden",
    },
    trendBar: { height: 10, borderRadius: 5, backgroundColor: c.primary },
    trendCount: { fontSize: 12, fontWeight: "700", color: c.sub, width: 24, textAlign: "right" },

    highlightGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    highlightCell: { flexBasis: "31%", flexGrow: 0, gap: 4 },
    highlightImage: { width: "100%", aspectRatio: 1, borderRadius: 10 },
    highlightName: { fontSize: 11, color: c.sub, fontWeight: "600" },

    firstVisit: { gap: 12 },

    proBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      backgroundColor: c.primary,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    proBadgeText: { fontSize: 11, fontWeight: "800", color: c.onPrimary },
    // 中身が1行の空状態(眠っている行きたい・思い出ハイライト)だと、重ねた「Pro で見る」の
    // ピルより低くなってはみ出し・切れが起きるため、ピルが収まる高さを確保して中身を縦中央に置く。
    locked: { minHeight: 72, justifyContent: "center" },
    lockedBody: { opacity: 0.25 },
    lockOverlay: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    lockPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.primaryBorder,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    lockText: { fontSize: 13, fontWeight: "800", color: c.primary },
  }),
);
