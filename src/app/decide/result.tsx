import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { hofSurface } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import { priceRangeLabel } from "@/domain/priceRange";
import { buildExternalMapUrl } from "@/services/externalMap";
import { Button } from "@/ui/Button";
import { RatingSummaryRows, StatusIcons } from "@/ui/RestaurantIndicators";
import { TagChip } from "@/ui/TagChip";

/**
 * 決定結果(共通)。主アクションは外部マップを開く (docs/specs/decide-flow.md #完了後go)。
 * 呼出側(ホーム今日の一店・各決定モード)がセッションをcomplete済みの前提で、
 * restaurantId(+sessionId)を受け取って表示する。営業時間・予約・経路は外部に委ねる。
 * 画像・評価・住所などのサマリカードを見せ、タップで店舗プレビューへ。
 */
export default function DecideResultScreen() {
  const { restaurantId, sessionId } = useLocalSearchParams<{
    restaurantId?: string;
    sessionId?: string;
  }>();

  const { data: restaurant, isLoading } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: !!restaurantId,
  });

  if (isLoading || !restaurant) {
    return <View style={styles.screen} />;
  }

  const meta = [
    restaurant.genre,
    restaurant.area,
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.eyebrow}>今日はここ</Text>
      <Pressable
        style={[styles.card, restaurant.hallOfFame && styles.cardHof]}
        onPress={() =>
          router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurant.id } })
        }
      >
        {restaurant.thumbnailUrl ? (
          <Image source={{ uri: restaurant.thumbnailUrl }} style={styles.cardImage} />
        ) : (
          <View style={[styles.cardImage, styles.cardPlaceholder]}>
            <Ionicons name="restaurant-outline" size={44} color="#9CA3AF" />
          </View>
        )}
        <View style={styles.cardBody}>
          <RatingSummaryRows restaurant={restaurant} />
          <View style={styles.titleLine}>
            <Text style={styles.title}>{restaurant.name}</Text>
            <StatusIcons restaurant={restaurant} size={18} />
          </View>
          {meta.length > 0 && <Text style={styles.meta}>{meta}</Text>}
          {!!restaurant.address && (
            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={14} color="#6B7280" />
              <Text style={styles.address} numberOfLines={2}>
                {restaurant.address}
              </Text>
            </View>
          )}
          {restaurant.tags.length > 0 && (
            <View style={styles.tags}>
              {restaurant.tags.map((tag) => (
                <TagChip key={tag.id} tag={tag} size="sm" />
              ))}
            </View>
          )}
          <Text style={styles.previewHint}>タップして店舗詳細を見る</Text>
        </View>
      </Pressable>
      <View style={styles.actions}>
        <Button
          label="Googleマップで開く"
          onPress={() => Linking.openURL(buildExternalMapUrl(restaurant))}
        />
        <Button
          label="行ったら記録する"
          variant="secondary"
          onPress={() =>
            router.push({
              pathname: "/visit-form" as never,
              params: { restaurantId: restaurant.id, sessionId },
            })
          }
        />
        {/* スタックを畳んでホーム(タブ)まで戻る。router.back()だと直前画面に戻ってしまう。 */}
        <Button label="ホームに戻る" variant="secondary" onPress={() => router.dismissTo("/")} />
      </View>
      <Text style={styles.hint}>行ったかどうかは、次にアプリを開いたときに聞きます。</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { flexGrow: 1, padding: 20, gap: 12, justifyContent: "center", paddingBottom: 32 },
  eyebrow: { fontSize: 13, color: "#6B7280", fontWeight: "700", textAlign: "center" },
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
  cardHof: { ...hofSurface },
  cardImage: { height: 160, width: "100%" },
  cardPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E5E7EB",
  },
  cardBody: { padding: 18, gap: 8 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "800", flexShrink: 1 },
  meta: { fontSize: 13, color: "#6B7280" },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  address: { fontSize: 13, color: "#6B7280", flexShrink: 1 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  previewHint: { fontSize: 12, color: "#9CA3AF", marginTop: 4 },
  actions: { gap: 10, marginTop: 12 },
  hint: { fontSize: 12, color: "#9CA3AF", textAlign: "center", marginTop: 8 },
});
