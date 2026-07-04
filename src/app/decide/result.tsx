import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { buildExternalMapUrl } from "@/services/externalMap";
import { Button } from "@/ui/Button";

/**
 * 決定結果(共通)。主アクションは外部マップを開く (docs/specs/decide-flow.md #完了後go)。
 * 呼出側(ホーム今日の一店・各決定モード)がセッションをcomplete済みの前提で、
 * restaurantId(+sessionId)を受け取って表示する。営業時間・予約・経路は外部に委ねる。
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
    return <View style={styles.container} />;
  }

  const meta = [restaurant.genre, restaurant.area, restaurant.nearestStation]
    .filter(Boolean)
    .join(" / ");

  return (
    <View style={styles.container}>
      <Pressable
        style={styles.summary}
        onPress={() =>
          router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurant.id } })
        }
      >
        <Text style={styles.eyebrow}>今日はここ</Text>
        <Text style={styles.title}>{restaurant.name}</Text>
        {meta.length > 0 && <Text style={styles.meta}>{meta}</Text>}
        <Text style={styles.previewHint}>タップして店舗詳細を見る</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 8, justifyContent: "center" },
  summary: { gap: 8 },
  eyebrow: { fontSize: 13, color: "#6B7280", fontWeight: "700", textAlign: "center" },
  title: { fontSize: 26, fontWeight: "800", textAlign: "center" },
  meta: { fontSize: 14, color: "#6B7280", textAlign: "center" },
  previewHint: { fontSize: 12, color: "#9CA3AF", textAlign: "center" },
  actions: { gap: 10, marginTop: 24 },
  hint: { fontSize: 12, color: "#9CA3AF", textAlign: "center", marginTop: 16 },
});
