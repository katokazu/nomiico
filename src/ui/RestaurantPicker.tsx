import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { LoadError } from "@/ui/LoadError";
import { RestaurantCover } from "@/ui/RestaurantImage";
import { colors, radii, themedStyles } from "@/ui/theme";
import { Skeleton } from "@/ui/Skeleton";

/** 全リストの登録済みの店から1つ選ぶ。追記先や統合相手を選ぶ画面で使う。 */
export function RestaurantPicker({
  label,
  excludeId,
  onPick,
}: {
  label: string;
  excludeId?: string;
  onPick: (restaurant: Restaurant) => void;
}) {
  const [query, setQuery] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", "search", "allLists", query.trim()],
    queryFn: () =>
      localSqliteRepository.restaurants.search(
        { nameQuery: query, searchScope: "all" },
        { key: "updatedAt", direction: "desc" },
        { ignoreActiveList: true },
      ),
    placeholderData: (previous) => previous,
  });

  return (
    <>
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.faint} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="店名・住所・メモで探す（全リスト）"
          placeholderTextColor={colors.faint}
          accessibilityLabel={label}
          autoCorrect={false}
        />
      </View>
      {isError ? (
        <LoadError onRetry={() => void refetch()} />
      ) : (
        <FlatList
          data={(data ?? []).filter((restaurant) => restaurant.id !== excludeId)}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <PickerRow restaurant={item} onPress={() => onPick(item)} />}
          ListEmptyComponent={
            isLoading ? (
              <Skeleton kind="row" />
            ) : (
              <Text style={styles.note}>お店が見つかりません。</Text>
            )
          }
        />
      )}
    </>
  );
}

function PickerRow({ restaurant, onPress }: { restaurant: Restaurant; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityRole="button">
      <RestaurantCover
        restaurant={restaurant}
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
