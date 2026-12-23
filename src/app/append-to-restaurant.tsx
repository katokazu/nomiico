import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { formValuesFromDraft } from "@/domain/restaurantForm";
import { useFormLabels } from "@/state/useFormLabels";
import { AppendConfirm } from "@/ui/AppendConfirm";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { colors, radii, themedStyles } from "@/ui/theme";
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
  const [query, setQuery] = useState("");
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
  const { data: found, isLoading: searching } = useQuery({
    queryKey: ["restaurants", "search", "allLists", query.trim()],
    queryFn: () =>
      localSqliteRepository.restaurants.search(
        { nameQuery: query, searchScope: "all" },
        { key: "updatedAt", direction: "desc" },
        { ignoreActiveList: true },
      ),
    enabled: !targetId,
    placeholderData: (previous) => previous,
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
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.faint} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="店名・住所・メモで探す（全リスト）"
          placeholderTextColor={colors.faint}
          accessibilityLabel="追加先のお店を検索"
          autoCorrect={false}
        />
      </View>
      <FlatList
        data={found ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <TargetRow restaurant={item} onPress={() => setTargetId(item.id)} />}
        ListEmptyComponent={
          searching ? null : <Text style={styles.note}>お店が見つかりません。</Text>
        }
      />
    </View>
  );
}

function TargetRow({ restaurant, onPress }: { restaurant: Restaurant; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityRole="button">
      <RestaurantImage
        uri={restaurant.thumbnailUrl}
        style={styles.thumbnail}
        iconSize={16}
        showLabel={false}
      />
      <View style={styles.rowText}>
        <Text style={styles.name}>{restaurant.name}</Text>
        {/* 同じ店名の支店を見分けられるよう、住所を出す。 */}
        <Text style={styles.note} numberOfLines={1}>
          {restaurant.address ||
            restaurant.areas.map((area) => area.name).join(" / ") ||
            "住所は未登録"}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.faint} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 20 },
    headerAction: { fontSize: 14, fontWeight: "700", color: c.primary },
    note: { fontSize: 13, color: c.sub, lineHeight: 19 },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      margin: 20,
      marginBottom: 0,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    input: { flex: 1, padding: 0, fontSize: 15, color: c.ink },
    list: { padding: 20, gap: 8 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 12,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    thumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.surfaceAlt },
    rowText: { flex: 1, gap: 2 },
    name: { fontSize: 15, fontWeight: "700", color: c.ink },
  }),
);
