import { useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { formValuesFromDraft } from "@/domain/restaurantForm";
import { useFormLabels } from "@/state/useFormLabels";
import { AppendConfirm } from "@/ui/AppendConfirm";
import { Button } from "@/ui/Button";
import { RestaurantPicker } from "@/ui/RestaurantPicker";
import { themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/**
 * 下書きを登録済みのお店に追加する (docs/specs/drafts.md D7)。
 * 全リストから店を選び、足す内容を確かめてから書き込む。restaurantId があれば確認から始める。
 */
export default function AppendToRestaurantScreen() {
  const { draftId, restaurantId } = useLocalSearchParams<{
    draftId: string;
    restaurantId?: string;
  }>();
  const [targetId, setTargetId] = useState<string | undefined>(restaurantId);
  const labels = useFormLabels();

  const draftQuery = useQuery({
    queryKey: ["drafts", draftId],
    queryFn: () => localSqliteRepository.drafts.findById(draftId),
    refetchOnMount: "always",
  });
  const targetQuery = useQuery({
    queryKey: ["restaurants", targetId],
    queryFn: () => localSqliteRepository.restaurants.findById(targetId!),
    enabled: !!targetId,
  });
  const draft = draftQuery.data;
  if (!draftQuery.isFetchedAfterMount || !labels.isReady) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!draft) {
    return (
      <View style={styles.center}>
        <Text style={styles.note}>この下書きはすでに登録または削除されています。</Text>
        <Button label="閉じる" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  if (targetId) {
    if (!targetQuery.data) {
      return (
        <View style={styles.center}>
          {targetQuery.isLoading ? (
            <ActivityIndicator />
          ) : (
            <>
              <Text style={styles.note}>このお店は見つかりませんでした。下書きは残っています。</Text>
              <Button
                label="お店を選び直す"
                variant="secondary"
                onPress={() => setTargetId(undefined)}
              />
            </>
          )}
        </View>
      );
    }
    return (
      <View style={styles.screen}>
        <Stack.Screen
          options={{
            title: "追加する内容の確認",
            headerRight: () => (
              <Pressable
                onPress={() => setTargetId(undefined)}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={styles.headerAction}>お店を選び直す</Text>
              </Pressable>
            ),
          }}
        />
        <AppendConfirm
          // 別の画面で店が変わったら、確認内容も作り直す。
          key={`${targetQuery.data.id}:${targetQuery.data.updatedAt}`}
          target={targetQuery.data}
          source={formValuesFromDraft(draft, labels, null).values}
          labels={labels}
          draft={draft}
          onDone={(restaurant, draftKept) => {
            router.back();
            showToast(
              draftKept
                ? `「${restaurant.name}」に追加し、下書きも残しました`
                : `「${restaurant.name}」に追加しました`,
              [
                {
                  label: "開く",
                  onPress: () =>
                    router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } }),
                },
              ],
            );
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "登録済みのお店に追加", headerRight: undefined }} />
      <RestaurantPicker label="追加先のお店を検索" onPick={(restaurant) => setTargetId(restaurant.id)} />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 20 },
    headerAction: { fontSize: 14, fontWeight: "700", color: c.primary },
    note: { fontSize: 13, color: c.sub, lineHeight: 19 },
  }),
);
