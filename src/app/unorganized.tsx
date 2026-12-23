import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import {
  UNORGANIZED_LABELS,
  unorganizedReasons,
  type UnorganizedReason,
} from "@/domain/unorganized";
import { usePreferences } from "@/state/usePreferences";
import { LoadError } from "@/ui/LoadError";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { themedStyles } from "@/ui/theme";
import { useRestaurantRowActions } from "@/ui/useRestaurantRowActions";

const REASONS = Object.keys(UNORGANIZED_LABELS) as UnorganizedReason[];

/**
 * 未整理のお店 (docs/specs/save-and-browse.md A9)。
 * 登録済みの店のうち、仮の店名・エリアなし・ジャンルなしを理由別に見つけて直す。
 * 店になる前の「あとで整理」とは別で、ここに出る店もそのまま抽選できる。
 */
export default function UnorganizedScreen() {
  const [filter, setFilter] = useState<UnorganizedReason | null>(null);
  const viewMode = usePreferences()?.viewMode;
  const actions = useRestaurantRowActions();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["restaurants", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });
  const items = useMemo(
    () =>
      (data ?? [])
        .map((restaurant) => ({ restaurant, reasons: unorganizedReasons(restaurant) }))
        .filter(({ reasons }) => reasons.length > 0),
    [data],
  );
  const shown = filter ? items.filter(({ reasons }) => reasons.includes(filter)) : items;

  return (
    <View style={styles.screen}>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filters}
        >
          <Chip
            label={`すべて ${items.length}`}
            selected={filter === null}
            onPress={() => setFilter(null)}
          />
          {REASONS.map((reason) => (
            <Chip
              key={reason}
              label={`${UNORGANIZED_LABELS[reason]} ${
                items.filter(({ reasons }) => reasons.includes(reason)).length
              }`}
              selected={filter === reason}
              onPress={() => setFilter(reason)}
            />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={shown}
        keyExtractor={({ restaurant }) => restaurant.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <RestaurantListRow
            restaurant={item.restaurant}
            viewMode={viewMode}
            matchText={item.reasons.map((reason) => UNORGANIZED_LABELS[reason]).join("・")}
            actions={actions}
          />
        )}
        ListEmptyComponent={
          isError ? (
            <LoadError onRetry={() => void refetch()} />
          ) : isLoading ? null : (
            <Text style={styles.empty}>
              {filter
                ? `「${UNORGANIZED_LABELS[filter]}」のお店はありません。`
                : "未整理のお店はありません。"}
            </Text>
          )
        }
      />
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.chip, selected && styles.chipOn]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    filters: { gap: 8, paddingHorizontal: 20, paddingTop: 16 },
    chip: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    chipOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    chipLabel: { fontSize: 13, fontWeight: "700", color: c.sub },
    chipLabelOn: { color: c.primaryDark },
    list: { padding: 20, gap: 10 },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40 },
  }),
);
