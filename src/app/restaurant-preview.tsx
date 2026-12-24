import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { urlTitle } from "@/domain/urlLabels";
import { priceRangeLabel } from "@/domain/priceRange";
import { BusinessStatusLabel } from "@/ui/BusinessStatusLabel";
import { formatDate, sinceLastVisitLabel } from "@/ui/dateLabels";
import { MemoText } from "@/ui/MemoText";
import { Skeleton } from "@/ui/Skeleton";
import { RestaurantPhotos } from "@/ui/RestaurantPhotos";
import { LoadError } from "@/ui/LoadError";
import { copyText, openLink } from "@/ui/openLink";
import { describeLink } from "@/ui/serviceLinks";
import { StatusIcons } from "@/ui/RestaurantIndicators";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { colors, themedStyles } from "@/ui/theme";
import { Button } from "@/ui/Button";

/**
 * 店舗プレビュー(表示専用)。決定モードの候補・結果アイテムのタップ先。
 * 編集・記録・アーカイブ等の操作は持たず、決めるために見返すだけの画面
 * (編集は保存タブ→店舗詳細から)。
 */
export default function RestaurantPreviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();

  const { data: restaurant, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", id],
    queryFn: () => localSqliteRepository.restaurants.findById(id),
    enabled: !!id,
  });

  // 閲覧履歴の記録。表示できた店舗のみ対象で、失敗しても画面表示は妨げない。
  useEffect(() => {
    if (!restaurant) {
      return;
    }
    localSqliteRepository.viewHistory
      .record(restaurant.id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["viewHistory"] }))
      .catch(() => {});
  }, [restaurant?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) {
    return <Skeleton kind="detail" />;
  }

  if (isError && !restaurant) {
    return <LoadError onRetry={() => void refetch()} />;
  }

  if (!restaurant) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>お店が見つかりませんでした。</Text>
        <Button label="戻る" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");
  const sceneTags = restaurant.tags.filter((tag) => tag.category === "situation");
  const generalTags = restaurant.tags.filter((tag) => tag.category !== "situation");

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <RestaurantPhotos restaurant={restaurant} />

      <View style={styles.header}>
        <View style={styles.titleLine}>
          <Text
            style={styles.title}
            onLongPress={() => void copyText("店名", restaurant.name)}
          >
            {restaurant.name}
          </Text>
          <StatusIcons restaurant={restaurant} size={18} />
        </View>
        <BusinessStatusLabel status={restaurant.businessStatus} />
        {!!meta && <Text style={styles.meta}>{meta}</Text>}
        {!!restaurant.address && (
          <Text
            style={styles.meta}
            onLongPress={() => void copyText("住所", restaurant.address!)}
          >
            {restaurant.address}
          </Text>
        )}
        {(sceneTags.length > 0 || generalTags.length > 0) && (
          <View style={styles.tagGroups}>
            {sceneTags.length > 0 && (
              <View style={styles.tagGroup}>
                <Text style={styles.tagGroupLabel}>シーン</Text>
                <View style={styles.tagRow}>
                  {sceneTags.map((tag) => (
                    <TagChip key={tag.id} tag={tag} size="sm" />
                  ))}
                </View>
              </View>
            )}
            {generalTags.length > 0 && (
              <View style={styles.tagGroup}>
                <Text style={styles.tagGroupLabel}>タグ</Text>
                <View style={styles.tagRow}>
                  {generalTags.map((tag) => (
                    <TagChip key={tag.id} tag={tag} size="sm" />
                  ))}
                </View>
              </View>
            )}
          </View>
        )}
      </View>

      {!!restaurant.memo && (
        <View style={styles.memoBox}>
          <MemoText style={styles.memoText} text={restaurant.memo} />
        </View>
      )}

      <View style={styles.ratings}>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>行きたい度</Text>
          <StarRating value={restaurant.desireLevel} size={18} symbol="walk" />
        </View>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>個人的評価</Text>
          {restaurant.personalRating > 0 ? (
            <StarRating value={restaurant.personalRating} size={18} />
          ) : (
            <Text style={styles.valueMuted}>未評価</Text>
          )}
        </View>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>訪問回数</Text>
          <Text style={styles.value}>{restaurant.visitCount}回</Text>
        </View>
        {!!restaurant.lastVisitedAt && (
          <View style={styles.ratingRow}>
            <Text style={styles.label}>最終訪問</Text>
            <Text style={styles.value}>{`${formatDate(restaurant.lastVisitedAt)}（${sinceLastVisitLabel(restaurant.lastVisitedAt)}）`}</Text>
          </View>
        )}
        <View style={styles.ratingRow}>
          <Text style={styles.label}>保存日</Text>
          <Text style={styles.value}>{formatDate(restaurant.createdAt)}</Text>
        </View>
      </View>

      {[restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])]
        .filter((url): url is string => !!url)
        .map((url) => {
          const link = describeLink(url);
          return (
            <Pressable
              key={url}
              style={styles.link}
              onPress={() => openLink(url)}
              onLongPress={() => void copyText("URL", url)}
              accessibilityRole="link"
              accessibilityHint="長押しでURLをコピーします"
            >
              <Ionicons name={link.icon} size={18} color={colors.primaryDark} />
              <Text style={styles.linkText} numberOfLines={1}>
                {[urlTitle(url, restaurant.urlLabels) ?? link.service, link.host]
                  .filter(Boolean)
                  .join("・")}
              </Text>
              <Ionicons name="open-outline" size={15} color={colors.primaryDark} />
            </Pressable>
          );
        })}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 16 },
    empty: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center" },
    header: { gap: 6 },
    titleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    title: { fontSize: 24, fontWeight: "800", flexShrink: 1, color: c.ink },
    meta: { fontSize: 14, color: c.sub },
    tagGroups: { gap: 8, marginTop: 4 },
    tagGroup: { gap: 5 },
    tagGroupLabel: { fontSize: 12, color: c.sub, fontWeight: "700" },
    tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    memoBox: { backgroundColor: c.surfaceAlt, borderRadius: 12, padding: 14 },
    memoText: { fontSize: 14, color: c.body, lineHeight: 20 },
    ratings: { gap: 10 },
    ratingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    label: { fontSize: 13, color: c.sub, fontWeight: "700" },
    value: { fontSize: 14, fontWeight: "700", color: c.body },
    link: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
    },
    linkText: { flex: 1, fontSize: 14, fontWeight: "600", color: c.primaryDark },
    valueMuted: { fontSize: 14, color: c.faint },
  }),
);
