import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { DEFAULT_LIST_FIELDS, LIST_FIELDS, resolveListFields } from "@/domain/listFields";
import type { Restaurant } from "@/domain/models";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { CriteriaChip } from "@/ui/CriteriaFields";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { themedStyles } from "@/ui/theme";
import { ViewModeSwitch } from "@/ui/ViewModeSwitch";

/** 一覧に出す項目を選ぶ (docs/specs/follow-up/registration-and-search.md UX04)。 */
export default function ListDisplayScreen() {
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const { data: restaurants } = useQuery({
    queryKey: ["restaurants", "displaySample"],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });
  if (!preferences) return <ActivityIndicator style={styles.loading} />;
  const fields = resolveListFields(preferences.listFields);
  const viewMode = preferences.viewMode ?? "normal";

  return (
    <>
      <Stack.Screen options={{ title: "一覧の表示項目" }} />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.text}>
          保存・探すの一覧に出す項目を選びます。店名と操作のアイコンはいつも出ます。
        </Text>
        <View style={styles.chips}>
          {LIST_FIELDS.map(({ id, label }) => (
            <CriteriaChip
              key={id}
              label={label}
              selected={fields.has(id)}
              onPress={() =>
                void setPreference(
                  "listFields",
                  LIST_FIELDS.map((field) => field.id).filter((field) =>
                    field === id ? !fields.has(id) : fields.has(field),
                  ),
                )
              }
            />
          ))}
        </View>
        <View style={styles.header}>
          <Text style={styles.title}>見本</Text>
          <ViewModeSwitch />
        </View>
        <View pointerEvents="none">
          <RestaurantListRow
            restaurant={restaurants?.[0] ?? SAMPLE}
            viewMode={viewMode}
            fields={fields}
          />
        </View>
        {fields.has("photo") && viewMode === "compact" && (
          <Text style={styles.text}>コンパクト表示では、写真を出しません。</Text>
        )}
        {!!preferences.listFields && (
          <Button
            label="標準に戻す"
            variant="secondary"
            icon="refresh"
            onPress={() => void setPreference("listFields", undefined)}
          />
        )}
        <Text style={styles.text}>
          標準：
          {LIST_FIELDS.filter(({ id }) => DEFAULT_LIST_FIELDS.includes(id))
            .map(({ label }) => label)
            .join("、")}
        </Text>
      </ScrollView>
    </>
  );
}

const SAMPLE: Restaurant = {
  id: "sample",
  name: "大衆酒場 ことぶき 新橋駅前店",
  sourceType: "manual",
  priceRange: "4000",
  memo: "煮込みがおすすめ。早い時間が空いている",
  desireLevel: 4,
  favorite: false,
  personalRating: 4,
  hallOfFame: false,
  visited: true,
  visitCount: 3,
  archived: false,
  genres: [{ id: "g", name: "居酒屋", icon: "beer", isSystem: false }],
  areas: [{ id: "a", name: "新橋", isSystem: false }],
  lists: [],
  tags: [],
  createdAt: "2026-04-01T03:00:00.000Z",
  updatedAt: "2026-04-01T03:00:00.000Z",
  lastVisitedAt: "2026-05-01T03:00:00.000Z",
};

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1 },
    container: { padding: 16, gap: 14 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    title: { fontSize: 17, fontWeight: "800", color: c.ink },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  }),
);
