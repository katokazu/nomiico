import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { localSqliteRepository } from "@/data/sqlite";
import { draftTitle } from "@/domain/draft";
import type { Draft } from "@/domain/models";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { relativeDateTime } from "@/ui/dateLabels";
import { ViewableImage } from "@/ui/ImageViewer";
import { describeLink } from "@/ui/serviceLinks";
import { radii, themedStyles } from "@/ui/theme";

/**
 * まとめて整理 (docs/specs/drafts.md D9)。
 *
 * 開いた時点の下書きを順に1件ずつ見せる。登録・削除・追記で消えたら次へ進み、「あとで」は
 * 今回だけ飛ばす。一巡したら終わりで、途中でやめても残りはそのまま一覧にある。
 */
export default function DraftsOrganizeScreen() {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { data: drafts, isError, isFetchedAfterMount } = useQuery({
    queryKey: ["drafts", "list"],
    queryFn: () => localSqliteRepository.drafts.list(),
    refetchOnMount: "always",
  });
  const [order, setOrder] = useState<string[] | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  if (!order && isFetchedAfterMount && drafts) setOrder(drafts.map((draft) => draft.id));

  const deleteMutation = useSingleMutation<void, Draft>({
    mutationFn: (draft) => localSqliteRepository.drafts.delete(draft.id),
    onSuccess: () => refreshRestaurantQueries(queryClient),
    onError: () => Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。"),
  });

  if (!order || !drafts) {
    return (
      <View style={styles.center}>
        {isError ? <Text style={styles.meta}>読み込めませんでした。</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const byId = new Map(drafts.map((draft) => [draft.id, draft]));
  // 登録・削除で消えたものと「あとで」にしたものを除いた最初の1件が、いま見るもの。
  const index = order.findIndex((id) => byId.has(id) && !skipped.has(id));
  const draft = index >= 0 ? byId.get(order[index]) : undefined;

  if (!draft) {
    const handled = order.filter((id) => !byId.has(id)).length;
    const remaining = order.length - handled;
    return (
      <View style={styles.center}>
        <Text style={styles.title}>ひと通り確認しました</Text>
        <Text style={styles.meta}>
          {remaining > 0
            ? `${handled}件を整理しました。${remaining}件は「あとで整理」に残っています。`
            : `${handled}件すべて整理しました。`}
        </Text>
        <Button label="閉じる" onPress={() => router.back()} />
      </View>
    );
  }

  const confirmDelete = () =>
    Alert.alert("下書きを削除", `「${draftTitle(draft)}」を削除しますか？元に戻せません。`, [
      { text: "キャンセル", style: "cancel" },
      { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate(draft) },
    ]);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: `${index + 1} / ${order.length}` }} />
      <ScrollView key={draft.id} contentContainerStyle={styles.container}>
        {draft.imageUri && (
          <ViewableImage uri={draft.imageUri} style={styles.image} iconSize={36} />
        )}
        <Text style={styles.title}>{draftTitle(draft)}</Text>
        {!!draft.memo && draft.memo.trim() !== draftTitle(draft) && (
          <Text style={styles.memo}>{draft.memo}</Text>
        )}
        {draft.urls.map((url) => {
          const link = describeLink(url);
          return (
            <Text key={url} style={styles.meta} numberOfLines={2}>
              {link.service ? `${link.service}　` : ""}
              {url}
            </Text>
          );
        })}
        <Text style={styles.meta}>
          {[relativeDateTime(draft.createdAt), draft.listName].filter(Boolean).join("　")}
        </Text>
      </ScrollView>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          label="登録する"
          icon="restaurant-outline"
          onPress={() =>
            router.push({ pathname: "/restaurant-form", params: { draftId: draft.id } })
          }
          disabled={deleteMutation.isPending}
        />
        <View style={styles.row}>
          <View style={styles.half}>
            <Button
              label="あとで"
              variant="secondary"
              onPress={() => setSkipped((current) => new Set([...current, draft.id]))}
              disabled={deleteMutation.isPending}
            />
          </View>
          <View style={styles.half}>
            <Button
              label="削除"
              variant="secondary"
              onPress={confirmDelete}
              disabled={deleteMutation.isPending}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
    container: { padding: 20, gap: 14 },
    image: { width: "100%", height: 280, borderRadius: radii.md, backgroundColor: c.surfaceAlt },
    title: { fontSize: 20, fontWeight: "800", color: c.ink, lineHeight: 28 },
    memo: { fontSize: 15, color: c.body, lineHeight: 23 },
    meta: { fontSize: 13, color: c.sub, lineHeight: 20 },
    actions: {
      gap: 10,
      paddingHorizontal: 20,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.background,
    },
    row: { flexDirection: "row", gap: 10 },
    half: { flex: 1 },
  }),
);
