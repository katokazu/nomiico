import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ANNUAL_PHOTO_LIMIT,
  ANNUAL_TOP_LABELS_LIMIT,
  DORMANT_DAYS,
  DORMANT_VISITED_LIMIT,
  WRAPPED_ACHIEVEMENT_TIERS,
  WRAPPED_DECIDING_MAX_MS,
  WRAPPED_LIGHT_MIN_VISITS,
  WRAPPED_STREAK_MIN_WEEKS,
} from "@/config/annualReview";
import { localSqliteRepository } from "@/data/sqlite";
import { defaultReviewYear } from "@/domain/annualReview";
import { buildWrappedSnapshot, deviceTimeZone, type WrappedSnapshot } from "@/domain/wrapped";
import { buildWrappedStories, lockedStories, toStorySnapshot } from "@/domain/wrappedStories";
import { showProUpsell } from "@/services/entitlement/upsell";
import { lightColors } from "@/ui/theme";
import WrappedStory from "@/ui/wrapped/WrappedStory";

/**
 * 年間振り返り (docs/specs/annual-review.md #ストーリーズ)。
 * 集計はここ(ネイティブ側)で済ませ、描画だけを DOM コンポーネントに任せる。
 * 閉じる・年の切り替え・一覧は、WebView が表示できないときも使えるようネイティブで置く。
 */
async function loadSnapshot(year: number): Promise<WrappedSnapshot> {
  const [review, decisionSessions] = await Promise.all([
    localSqliteRepository.stats.getAnnualReviewSource(year, ANNUAL_TOP_LABELS_LIMIT),
    localSqliteRepository.stats.listAnnualDecisionSessions(year),
  ]);
  return buildWrappedSnapshot(
    { review, decisionSessions },
    {
      now: new Date(),
      timeZone: deviceTimeZone(),
      dormantDays: DORMANT_DAYS,
      dormantLimit: DORMANT_VISITED_LIMIT,
      photoLimit: ANNUAL_PHOTO_LIMIT,
      lightMinVisits: WRAPPED_LIGHT_MIN_VISITS,
      decidingMaxMs: WRAPPED_DECIDING_MAX_MS,
      streakMinWeeks: WRAPPED_STREAK_MIN_WEEKS,
      achievementTiers: WRAPPED_ACHIEVEMENT_TIERS,
    },
  );
}

export default function AnnualReviewScreen() {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const yearsQuery = useQuery({
    queryKey: ["annualReview", "years"],
    queryFn: () => localSqliteRepository.stats.listReviewYears(),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });

  const years = yearsQuery.data ?? [];
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const year = pickedYear ?? (years.length > 0 ? defaultReviewYear(years, new Date()) : null);

  const snapshotQuery = useQuery({
    queryKey: ["annualReview", "wrapped", year],
    queryFn: () => loadSnapshot(year as number),
    enabled: year !== null,
  });

  const settings = settingsQuery.data;
  const isPro = settings?.proEntitlement ?? false;
  const snapshot = snapshotQuery.data;
  // Pro の状態が分かる前に描くと、購入済みの人にもロックが一瞬見えるため待つ。
  const story = useMemo(
    () =>
      snapshot && settings
        ? {
            key: `${snapshot.year}-${isPro}`,
            snapshot: toStorySnapshot(snapshot, isPro),
            stories: buildWrappedStories(snapshot, isPro),
            locked: isPro ? [] : lockedStories(snapshot),
          }
        : null,
    [snapshot, settings, isPro],
  );
  const [readyKey, setReadyKey] = useState<string | null>(null);

  const openDetail = () => {
    router.push({
      pathname: "/annual-review-detail" as never,
      params: year === null ? {} : { year: String(year) },
    });
  };

  // リンクから直接開いたときは戻る先がないので、ホームへ行く。
  const close = () => (router.canGoBack() ? router.back() : router.replace("/" as never));

  const failed = yearsQuery.isError || settingsQuery.isError || snapshotQuery.isError;
  const ready = story !== null && readyKey === story.key;

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar style="dark" />
      <View style={styles.bar}>
        <BarButton icon="close" label="閉じる" onPress={close} />
        <View style={styles.years}>
          {year !== null && years.length > 1 && (
            <BarButton
              icon="chevron-back"
              label="前の年"
              disabled={!years.includes(year - 1)}
              onPress={() => setPickedYear(year - 1)}
            />
          )}
          {year !== null && <Text style={styles.year}>{year}年</Text>}
          {year !== null && years.length > 1 && (
            <BarButton
              icon="chevron-forward"
              label="次の年"
              disabled={!years.includes(year + 1)}
              onPress={() => setPickedYear(year + 1)}
            />
          )}
        </View>
        <BarButton icon="list" label="一覧で見る" onPress={openDetail} />
      </View>

      <View style={styles.stage}>
        {story && (
          <WrappedStory
            key={story.key}
            snapshot={story.snapshot}
            stories={story.stories}
            lockedStories={story.locked}
            paused={!isFocused}
            onReady={async () => setReadyKey(story.key)}
            onOpenRestaurant={async (id) => {
              router.push({ pathname: "/restaurant-preview" as never, params: { id } });
            }}
            onOpenDetail={async () => openDetail()}
            onUpsell={async () => showProUpsell("annual_review")}
            onGoHome={async () => router.navigate("/" as never)}
            dom={{
              scrollEnabled: false,
              contentInsetAdjustmentBehavior: "never",
              style: styles.web,
            }}
          />
        )}
        {!ready && (
          <View style={styles.cover}>
            {failed ? (
              <Text style={styles.coverText}>
                振り返りを読み込めませんでした。閉じてから、もう一度開いてください。
              </Text>
            ) : (
              <ActivityIndicator color={lightColors.primary} />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

function BarButton({
  icon,
  label,
  onPress,
  disabled = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.barButton, disabled && styles.barButtonDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={24} color={lightColors.ink} />
    </Pressable>
  );
}

// ストーリーズは場面ごとに決まった配色を持つため、アプリのダークモードには追従させない。
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: lightColors.background },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
  },
  barButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  barButtonDisabled: { opacity: 0.25 },
  years: { flexDirection: "row", alignItems: "center" },
  year: { fontSize: 16, fontWeight: "800", color: lightColors.ink },
  stage: { flex: 1 },
  web: { flex: 1, backgroundColor: lightColors.background },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    backgroundColor: lightColors.background,
  },
  coverText: { fontSize: 15, lineHeight: 24, color: lightColors.body, textAlign: "center" },
});
