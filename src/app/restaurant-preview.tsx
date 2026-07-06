import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { priceRangeLabel } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StatusIcons } from "@/ui/RestaurantIndicators";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { themedStyles } from "@/ui/theme";

/**
 * 店舗プレビュー(表示専用)。決定モードの候補・結果アイテムのタップ先。
 * 編集・記録・アーカイブ等の操作は持たず、決めるために見返すだけの画面
 * (編集は保存タブ→店舗詳細から)。
 */
export default function RestaurantPreviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();

  const { data: restaurant, isLoading } = useQuery({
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
    return <View style={styles.empty} />;
  }

  if (!restaurant) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>お店が見つかりませんでした。</Text>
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
      <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.image} iconSize={44} />

      <View style={styles.header}>
        <View style={styles.titleLine}>
          <Text style={styles.title}>{restaurant.name}</Text>
          <StatusIcons restaurant={restaurant} size={18} />
        </View>
        {!!meta && <Text style={styles.meta}>{meta}</Text>}
        {!!restaurant.address && <Text style={styles.meta}>{restaurant.address}</Text>}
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
          <Text style={styles.memoText}>{restaurant.memo}</Text>
        </View>
      )}

      <View style={styles.ratings}>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>行きたい度</Text>
          <StarRating value={restaurant.desireLevel} size={18} symbol="walk" />
        </View>
        <View style={styles.ratingRow}>
          <Text style={styles.label}>お気に入り度</Text>
          {restaurant.favoriteLevel > 0 ? (
            <StarRating value={restaurant.favoriteLevel} size={18} symbol="heart" />
          ) : (
            <Text style={styles.valueMuted}>未評価</Text>
          )}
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
            <Text style={styles.value}>{dateLabel(restaurant.lastVisitedAt)}</Text>
          </View>
        )}
        <View style={styles.ratingRow}>
          <Text style={styles.label}>保存日</Text>
          <Text style={styles.value}>{dateLabel(restaurant.createdAt)}</Text>
        </View>
      </View>

      {[restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])]
        .filter((url): url is string => !!url)
        .map((url) => (
          <Button
            key={url}
            label={`連携元を開く (${hostLabel(url)})`}
            variant="secondary"
            onPress={() => Linking.openURL(url)}
          />
        ))}
    </ScrollView>
  );
}

function dateLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/** URLボタンの見分け用にホスト名だけを出す。URLとして不正なら先頭を切って出す。 */
function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 24);
  }
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 16 },
    empty: { flex: 1, padding: 20, justifyContent: "center" },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center" },
    image: { width: "100%", height: 180, borderRadius: 16, backgroundColor: c.surfaceAlt },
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
    valueMuted: { fontSize: 14, color: c.faint },
  }),
);
