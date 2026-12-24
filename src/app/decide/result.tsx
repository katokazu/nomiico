import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, hofSurface, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import { priceRangeLabel } from "@/domain/priceRange";
import { useGachaRequestStore } from "@/state/gachaRequestStore";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { LoadError } from "@/ui/LoadError";
import { openRestaurantMap } from "@/ui/openLink";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { RatingSummaryRows, StatusIcons } from "@/ui/RestaurantIndicators";
import { RestaurantShareSheet } from "@/ui/RestaurantShareSheet";
import { TagChip } from "@/ui/TagChip";
import { showToast } from "@/ui/Toast";
import { useUndoDecision } from "@/ui/useUndoDecision";
import { Skeleton } from "@/ui/Skeleton";

/**
 * 決定結果(共通)。主アクションは外部マップを開く (docs/specs/decide-flow.md #完了後go)。
 * 呼出側(ホーム今日の一店・各決定モード)がセッションをcomplete済みの前提で、
 * restaurantId(+sessionId)を受け取って表示する。営業時間・予約・経路は外部に委ねる。
 * 画像・評価・住所などのサマリカードを見せ、タップで店舗プレビューへ。
 * 満席・定休日だったときは「別のお店を選ぶ」から決め直せる (docs/specs/choice-and-visit.md G8)。
 */
export default function DecideResultScreen() {
  const { restaurantId, sessionId, from } = useLocalSearchParams<{
    restaurantId?: string;
    sessionId?: string;
    /** 直前のガチャの結果から来たとき。取り消したら、その結果へ戻る。 */
    from?: "gacha";
  }>();

  const queryClient = useQueryClient();
  const putGachaRequest = useGachaRequestStore((state) => state.put);
  const [sharing, setSharing] = useState(false);

  const undo = useUndoDecision();
  const afterUndo = async () => {
    showToast("決定を取り消しました");
    if (from !== "gacha") {
      const session = await localSqliteRepository.decisions.getSession(sessionId!).catch(() => null);
      if (session && session.mode !== "gacha") {
        router.replace({ pathname: "/decide/alternatives" as never, params: { sessionId } });
        return;
      }
    }
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  // 元の決定の記録うながしを止め、残りの候補から選び直せる画面へ進む。
  const retryMutation = useSingleMutation({
    mutationFn: async () => {
      if (!sessionId) return null;
      const session = await localSqliteRepository.decisions.getSession(sessionId);
      await localSqliteRepository.decisions.dismissRecordPrompt(sessionId);
      return session;
    },
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      if (session && session.mode !== "gacha") {
        router.push({ pathname: "/decide/alternatives" as never, params: { sessionId } });
        return;
      }
      const ids = (session?.candidates ?? []).map((candidate) => candidate.restaurantId);
      // 詳細からの単独決定のように、ほかの候補がもともと無いときは条件選択から始める。
      const others = ids.filter((id) => id !== restaurantId);
      const request = putGachaRequest({
        source: "retry",
        restaurantIds: others.length > 0 ? others : undefined,
        excludeIds: [restaurantId!],
        filter: others.length > 0 ? session?.filters : undefined,
        draw:
          session?.drawMethod && session.drawCount
            ? { method: session.drawMethod, count: session.drawCount }
            : undefined,
        replacesSessionId: sessionId,
      });
      router.push({ pathname: "/decide/gacha", params: { request } });
    },
    onError: () => showToast("候補を読み込めませんでした。もう一度お試しください"),
  });

  const confirmRetry = (name: string) =>
    Alert.alert(
      "別のお店を選びますか？",
      `「${name}」を除いて選び直します。行ったかどうかの確認も止めます。`,
      [
        { text: "このままにする", style: "cancel" },
        { text: "別のお店を選ぶ", onPress: () => retryMutation.mutate() },
      ],
    );

  const { data: restaurant, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: !!restaurantId,
  });

  if (isError) return <LoadError onRetry={() => void refetch()} />;
  if (isLoading) return <Skeleton kind="detail" />;
  if (!restaurant) {
    return (
      <View style={styles.missing}>
        <Text style={styles.missingText}>
          決めたお店が見つかりませんでした。削除されたか、開いたリンクが古い可能性があります。
        </Text>
        <Button label="ホームへ戻る" onPress={() => router.dismissTo("/")} />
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

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.eyebrow}>今日はここ</Text>
      <Pressable
        style={[styles.card, restaurant.hallOfFame && styles.cardHof]}
        onPress={() =>
          router.push({ pathname: "/restaurant-preview" as never, params: { id: restaurant.id } })
        }
      >
        <RestaurantCover restaurant={restaurant} style={styles.cardImage} iconSize={44} />
        <View style={styles.cardBody}>
          <RatingSummaryRows restaurant={restaurant} />
          <View style={styles.titleLine}>
            <Text style={styles.title}>{restaurant.name}</Text>
            <StatusIcons restaurant={restaurant} size={18} />
          </View>
          {meta.length > 0 && <Text style={styles.meta}>{meta}</Text>}
          {!!restaurant.address && (
            <View style={styles.addressRow}>
              <Ionicons name="location-outline" size={14} color={colors.sub} />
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
          onPress={() => openRestaurantMap(restaurant)}
        />
        <Button
          label="決まったお店を共有"
          icon="share-outline"
          variant="secondary"
          onPress={() => setSharing(true)}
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
      <Pressable
        style={styles.retry}
        onPress={() => confirmRetry(restaurant.name)}
        disabled={retryMutation.isPending}
        accessibilityRole="button"
      >
        <Text style={styles.retryLead}>満席・定休日だった？</Text>
        <Text style={styles.retryLabel}>別のお店を選ぶ</Text>
      </Pressable>
      {!!sessionId && (
        <Pressable
          style={styles.retry}
          onPress={() =>
            void undo.confirm({
              sessionId,
              name: restaurant.name,
              onUndone: () => void afterUndo(),
            })
          }
          disabled={undo.isPending}
          accessibilityRole="button"
        >
          <Text style={styles.retryLead}>押し間違えた？</Text>
          <Text style={styles.retryLabel}>決定を取り消す</Text>
        </Pressable>
      )}
      {sharing && (
        <RestaurantShareSheet
          context="decided"
          restaurants={[restaurant]}
          onClose={() => setSharing(false)}
        />
      )}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    missing: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    missingText: { fontSize: 14, color: c.sub, lineHeight: 21, textAlign: "center" },
    screen: { flex: 1 },
    container: { flexGrow: 1, padding: 20, gap: 12, justifyContent: "center", paddingBottom: 32 },
    eyebrow: { fontSize: 13, color: c.sub, fontWeight: "700", textAlign: "center" },
    card: {
      backgroundColor: c.surface,
      borderRadius: 20,
      // 幅を殿堂入りの枠線と揃える(理由はホームの hero と同じ)。
      borderWidth: 1,
      borderColor: c.surface,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    cardHof: { ...hofSurface(c) },
    cardImage: { height: 160, width: "100%" },
    cardBody: { padding: 18, gap: 8 },
    titleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    title: { fontSize: 24, fontWeight: "800", flexShrink: 1, color: c.ink },
    meta: { fontSize: 13, color: c.sub },
    addressRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    address: { fontSize: 13, color: c.sub, flexShrink: 1 },
    tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
    previewHint: { fontSize: 12, color: c.faint, marginTop: 4 },
    actions: { gap: 10, marginTop: 12 },
    retry: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      alignItems: "center",
      columnGap: 8,
      minHeight: 44,
    },
    retryLead: { fontSize: 13, color: c.sub },
    retryLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    hint: { fontSize: 12, color: c.faint, textAlign: "center", marginTop: 8 },
  }),
);
