import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import {
  ANNUAL_PHOTO_LIMIT,
  ANNUAL_TOP_LABELS_LIMIT,
  DORMANT_DAYS,
  DORMANT_VISITED_LIMIT,
} from "@/config/annualReview";
import { localSqliteRepository } from "@/data/sqlite";
import { buildAnnualReview, defaultReviewYear, type AnnualReview } from "@/domain/annualReview";
import type { LabelVisitCount } from "@/domain/models";
import { shareAnnualReviewImage } from "@/services/annualReview/shareImage";
import { showProUpsell } from "@/services/entitlement/upsell";
import { Button } from "@/ui/Button";
import { formatDate } from "@/ui/dateLabels";
import { LoadError } from "@/ui/LoadError";
import { ProSection } from "@/ui/ProSection";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { cardSurface, colors, themedStyles } from "@/ui/theme";

/**
 * 年間振り返り (docs/specs/annual-review.md)。Pro 機能。
 * まとめ(行った回数・行ったお店・新しく保存)は無料、以降のセクションとシェア画像は Pro。
 * 「眠っていた行きたいを実際に決めて行けた」ことを主役にする。
 */
async function loadReview(year: number): Promise<AnnualReview> {
  const source = await localSqliteRepository.stats.getAnnualReviewSource(
    year,
    ANNUAL_TOP_LABELS_LIMIT,
  );
  return buildAnnualReview(source, {
    dormantDays: DORMANT_DAYS,
    dormantLimit: DORMANT_VISITED_LIMIT,
    photoLimit: ANNUAL_PHOTO_LIMIT,
  });
}

function openPreview(restaurantId: string) {
  router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurantId } });
}

export default function AnnualReviewScreen() {
  const yearsQuery = useQuery({
    queryKey: ["annualReview", "years"],
    queryFn: () => localSqliteRepository.stats.listReviewYears(),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;

  const years = yearsQuery.data ?? [];
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const year = pickedYear ?? (years.length > 0 ? defaultReviewYear(years, new Date()) : null);

  const reviewQuery = useQuery({
    queryKey: ["annualReview", year],
    queryFn: () => loadReview(year as number),
    enabled: year !== null,
  });

  const cardRef = useRef<View>(null);
  const share = useMutation({
    mutationFn: () => shareAnnualReviewImage(cardRef, year as number),
    onError: () => {
      Alert.alert("画像を作れませんでした", "もう一度お試しください。");
    },
  });

  const review = reviewQuery.data;
  if ((yearsQuery.isError && !yearsQuery.data) || (reviewQuery.isError && !review)) {
    return (
      <LoadError
        onRetry={() => void (yearsQuery.isError ? yearsQuery.refetch() : reviewQuery.refetch())}
      />
    );
  }
  if (year === null || !review) {
    return <View style={styles.center} />;
  }

  const hasVisits = review.visitCount > 0;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      {years.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.years}
        >
          {years.map((item) => (
            <Pressable
              key={item}
              onPress={() => setPickedYear(item)}
              style={[styles.yearChip, item === year && styles.yearChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: item === year }}
            >
              <Text style={[styles.yearText, item === year && styles.yearTextActive]}>
                {item}年
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {/* シェア画像にもなるまとめカード。collapsable=false は Android の画像化に必要。 */}
      <View ref={cardRef} collapsable={false} style={styles.card}>
        <Text style={styles.cardYear}>{review.year}年の振り返り</Text>
        <Text style={styles.cardAsOf}>{asOfLabel(review.year)}</Text>
        <View style={styles.bigRow}>
          <BigNumber label="行った回数" value={review.visitCount} unit="回" />
          <BigNumber label="行ったお店" value={review.visitedRestaurantCount} unit="店" />
          <BigNumber label="新しく保存" value={review.newSavedCount} unit="店" />
        </View>
        {isPro && review.dormantVisited.count > 0 && (
          <CardLine
            icon="moon"
            text={`眠っていた行きたいに ${review.dormantVisited.count}店 行けました`}
          />
        )}
        {isPro && review.mostVisited && (
          <CardLine
            icon="repeat"
            text={`一番通ったお店：${review.mostVisited.restaurantName}（${review.mostVisited.count}回）`}
          />
        )}
        {isPro && review.topGenres[0] && (
          <CardLine icon="restaurant" text={`よく行ったジャンル：${review.topGenres[0].name}`} />
        )}
        <Text style={styles.cardBrand}>nomiico ・ 保存したお店から、今日の一店を決める</Text>
      </View>

      {!hasVisits ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>この年はまだ行った記録がありません。</Text>
          <Button
            label="今日の一店を見る"
            icon="home-outline"
            variant="secondary"
            onPress={() => router.navigate("/" as never)}
          />
        </View>
      ) : (
        <>
          <View style={styles.shareBox}>
            <Button
              label={share.isPending ? "画像を作っています…" : "画像にしてシェア"}
              icon={isPro ? "share-outline" : "lock-closed-outline"}
              onPress={() => (isPro ? share.mutate() : showProUpsell("annual_review"))}
              disabled={share.isPending}
            />
            {isPro && (
              <Text style={styles.shareNote}>上のカードが画像になります。店名も載ります。</Text>
            )}
          </View>

          {review.dormantVisited.count > 0 && (
            <ProSection
              title="眠っていたのに行けたお店"
              icon="moon-outline"
              isPro={isPro}
              upsellReason="annual_review"
            >
              <Text style={styles.lead}>
                保存してから{DORMANT_DAYS}日以上たって、やっと行けたお店が
                {review.dormantVisited.count}店ありました。
              </Text>
              <View style={styles.rows}>
                {review.dormantVisited.items.map((item) => (
                  <Pressable
                    key={item.restaurantId}
                    style={styles.row}
                    onPress={() => openPreview(item.restaurantId)}
                  >
                    <Text style={styles.rowName} numberOfLines={2}>
                      {item.restaurantName}
                    </Text>
                    <Text style={styles.rowMeta}>保存から{item.waitedDays}日</Text>
                  </Pressable>
                ))}
              </View>
            </ProSection>
          )}

          {review.mostVisited && (
            <ProSection
              title="一番通ったお店"
              icon="repeat-outline"
              isPro={isPro}
              upsellReason="annual_review"
            >
              <Pressable
                style={styles.row}
                onPress={() => review.mostVisited && openPreview(review.mostVisited.restaurantId)}
              >
                <Text style={styles.rowName} numberOfLines={2}>
                  {review.mostVisited.restaurantName}
                </Text>
                <Text style={styles.rowMeta}>{review.mostVisited.count}回</Text>
              </Pressable>
            </ProSection>
          )}

          <ProSection
            title="この年のあゆみ"
            icon="footsteps-outline"
            isPro={isPro}
            upsellReason="annual_review"
          >
            <View style={styles.factRow}>
              <Fact label="はじめて行ったお店" value={`${review.firstTimeCount}店`} />
              <Fact
                label="一番よく行った月"
                value={review.busiestMonth ? `${review.busiestMonth.month}月` : "—"}
                hint={review.busiestMonth ? `${review.busiestMonth.count}回` : undefined}
              />
            </View>
          </ProSection>

          {(review.topGenres.length > 0 || review.topAreas.length > 0) && (
            <ProSection
              title="よく行ったジャンル・エリア"
              icon="pie-chart-outline"
              isPro={isPro}
              upsellReason="annual_review"
            >
              <LabelList title="ジャンル" items={review.topGenres} />
              <LabelList title="エリア" items={review.topAreas} />
            </ProSection>
          )}

          {review.photos.length > 0 && (
            <ProSection
              title="写真で振り返る"
              icon="images-outline"
              isPro={isPro}
              upsellReason="annual_review"
            >
              <View style={styles.photoGrid}>
                {review.photos.map((photo) => (
                  <Pressable
                    key={photo.visitId}
                    style={styles.photoCell}
                    onPress={() => openPreview(photo.restaurantId)}
                  >
                    <RestaurantImage
                      thumbnail uri={photo.photoUri}
                      style={styles.photo}
                      iconSize={18}
                      showLabel={false}
                    />
                    <Text style={styles.photoName} numberOfLines={2}>
                      {photo.restaurantName}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ProSection>
          )}
        </>
      )}
    </ScrollView>
  );
}

/** 今年は「今日時点」の集計なので日付を添える。過去の年は空文字。 */
function asOfLabel(year: number): string {
  const now = new Date();
  if (year !== now.getFullYear()) return `${year}年1月〜12月`;
  return `${formatDate(now.toISOString())} 時点`;
}

function BigNumber({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <View style={styles.big}>
      <View style={styles.bigValueRow}>
        <Text style={styles.bigValue}>{value}</Text>
        <Text style={styles.bigUnit}>{unit}</Text>
      </View>
      <Text style={styles.bigLabel}>{label}</Text>
    </View>
  );
}

function CardLine({
  icon,
  text,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  text: string;
}) {
  return (
    <View style={styles.cardLine}>
      <Ionicons name={icon} size={15} color={colors.primary} />
      <Text style={styles.cardLineText} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
      {hint && <Text style={styles.factHint}>{hint}</Text>}
    </View>
  );
}

function LabelList({ title, items }: { title: string; items: LabelVisitCount[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.labelBlock}>
      <Text style={styles.labelTitle}>{title}</Text>
      {items.map((item, index) => (
        <View key={item.id} style={styles.labelRow}>
          <Text style={styles.labelRank}>{index + 1}</Text>
          <Text style={styles.labelName} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={styles.labelCount}>{item.count}回</Text>
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 22 },
    center: { flex: 1 },
    years: { gap: 8 },
    yearChip: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    yearChipActive: { backgroundColor: c.primary, borderColor: c.primary },
    yearText: { fontSize: 14, fontWeight: "700", color: c.body },
    yearTextActive: { color: c.onPrimary },

    card: {
      ...cardSurface(c),
      borderRadius: 18,
      padding: 20,
      gap: 12,
      backgroundColor: c.surface,
    },
    cardYear: { fontSize: 22, fontWeight: "800", color: c.ink },
    cardAsOf: { fontSize: 12, color: c.sub, marginTop: -8 },
    bigRow: { flexDirection: "row", gap: 8, paddingVertical: 4 },
    big: {
      flex: 1,
      alignItems: "center",
      gap: 2,
      backgroundColor: c.primarySoft,
      borderRadius: 12,
      paddingVertical: 12,
    },
    bigValueRow: { flexDirection: "row", alignItems: "baseline", gap: 2 },
    bigValue: { fontSize: 28, fontWeight: "800", color: c.primary },
    bigUnit: { fontSize: 13, fontWeight: "700", color: c.primary },
    bigLabel: { fontSize: 12, fontWeight: "600", color: c.sub },
    cardLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardLineText: { flex: 1, fontSize: 14, fontWeight: "600", color: c.body },
    cardBrand: { fontSize: 11, color: c.faint, textAlign: "right", marginTop: 4 },

    empty: { gap: 12, alignItems: "stretch" },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center" },

    shareBox: { gap: 6 },
    shareNote: { fontSize: 12, color: c.sub, textAlign: "center" },

    lead: { fontSize: 13, lineHeight: 20, color: c.body },
    rows: { gap: 8 },
    row: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowName: { flex: 1, fontSize: 15, fontWeight: "700", color: c.ink },
    rowMeta: { fontSize: 13, fontWeight: "600", color: c.sub },

    factRow: { flexDirection: "row", gap: 10 },
    fact: {
      ...cardSurface(c),
      flex: 1,
      borderRadius: 12,
      padding: 14,
      gap: 2,
    },
    factLabel: { fontSize: 12, fontWeight: "600", color: c.sub },
    factValue: { fontSize: 22, fontWeight: "800", color: c.ink },
    factHint: { fontSize: 12, color: c.sub },

    labelBlock: { gap: 6 },
    labelTitle: { fontSize: 13, fontWeight: "700", color: c.sub },
    labelRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    labelRank: { width: 18, fontSize: 14, fontWeight: "800", color: c.primary },
    labelName: { flex: 1, fontSize: 14, fontWeight: "600", color: c.ink },
    labelCount: { fontSize: 13, color: c.sub },

    photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    photoCell: { flexBasis: "31%", flexGrow: 0, gap: 4 },
    photo: { width: "100%", aspectRatio: 1, borderRadius: 10 },
    photoName: { fontSize: 11, color: c.sub, fontWeight: "600" },
  }),
);
