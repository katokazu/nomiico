import { useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { localSqliteRepository } from "@/data/sqlite";
import { DEFAULT_DRAW } from "@/domain/drawMethod";
import type { AppPreferences } from "@/domain/models";
import {
  shortcutNeedsFix,
  toCandidateFilter,
  toSearchCriteria,
  type Shortcut,
} from "@/domain/shortcuts";
import { takeConditionRequest } from "@/state/conditionRequestStore";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { CriteriaChip, CriteriaFields, CriteriaSection } from "@/ui/CriteriaFields";
import { DrawSettingsFields } from "@/ui/DrawSettingsFields";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { KeywordFields } from "@/ui/KeywordFields";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useDiscardGuard } from "@/ui/useDiscardGuard";

/** ショートカットの作成と編集 (docs/specs/follow-up/registration-and-search.md UX03)。 */
export default function ShortcutFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const preferences = usePreferences();
  if (!preferences) return <ActivityIndicator style={styles.screen} />;
  const existing = preferences.shortcuts?.find((shortcut) => shortcut.id === id);
  if (id && !existing) {
    return <Text style={styles.gone}>このショートカットは削除されています。</Text>;
  }
  return <ShortcutForm existing={existing} preferences={preferences} />;
}

function ShortcutForm({
  existing,
  preferences,
}: {
  existing?: Shortcut;
  preferences: AppPreferences;
}) {
  const insets = useSafeAreaInsets();
  const setPreference = useSetPreference();
  const lookups = useCriteriaLookups();
  const [baseline] = useState<Shortcut>(
    () =>
      existing ?? {
        id: Crypto.randomUUID(),
        version: 1,
        name: "",
        criteria: {},
        target: "gacha",
        draw: DEFAULT_DRAW,
        ...takeConditionRequest("shortcut"),
      },
  );
  const [value, setValue] = useState(baseline);
  const patch = (next: Partial<Shortcut>) => setValue((current) => ({ ...current, ...next }));
  const leave = useDiscardGuard({ dirty: JSON.stringify(value) !== JSON.stringify(baseline) });

  const { data: favorites } = useQuery({
    queryKey: ["savedSearches", "allFavorites"],
    queryFn: async () => {
      const [search, decision] = await Promise.all([
        localSqliteRepository.savedSearches.listFavorites(),
        localSqliteRepository.savedSearches.listDecisionFavorites(),
      ]);
      return [...search, ...decision];
    },
  });
  const { data: count } = useQuery({
    queryKey: ["restaurants", "search", value.criteria, "count"],
    queryFn: () => localSqliteRepository.restaurants.countSearch(value.criteria),
  });
  const broken = shortcutNeedsFix(value, lookups);

  const submit = async () => {
    const name = value.name.trim();
    if (!name || broken) {
      Alert.alert(
        "保存できません",
        broken
          ? "削除したラベルが条件に残っています。外してから保存してください。"
          : "名前を入力してください。",
      );
      return;
    }
    const item: Shortcut = {
      ...value,
      name,
      criteria: toSearchCriteria(value.criteria),
      draw: value.target === "gacha" ? (value.draw ?? DEFAULT_DRAW) : undefined,
    };
    const all = preferences.shortcuts ?? [];
    await setPreference(
      "shortcuts",
      existing ? all.map((old) => (old.id === item.id ? item : old)) : [...all, item],
    );
    leave(() => {
      router.back();
      showToast(existing ? "ショートカットを保存しました" : "ホームにショートカットを追加しました");
    });
  };

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      <Stack.Screen
        options={{ title: existing ? "ショートカットを編集" : "ショートカットを作る" }}
      />
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.section}>
          <Text style={styles.label}>名前</Text>
          <TextInput
            style={styles.input}
            value={value.name}
            onChangeText={(name) => patch({ name })}
            placeholder="例: 会社ランチ"
            placeholderTextColor={colors.faint}
            accessibilityLabel="ショートカットの名前"
            maxLength={20}
          />
        </View>

        <CriteriaSection label="開く画面">
          <CriteriaChip
            label="ガチャ"
            role="radio"
            selected={value.target === "gacha"}
            onPress={() => patch({ target: "gacha" })}
          />
          <CriteriaChip
            label="一覧（探す）"
            role="radio"
            selected={value.target === "list"}
            onPress={() => patch({ target: "list" })}
          />
        </CriteriaSection>
        {value.target === "gacha" && (
          <DrawSettingsFields
            value={value.draw ?? DEFAULT_DRAW}
            filter={toCandidateFilter(value.criteria)}
            onChange={(draw) => patch({ draw })}
          />
        )}

        <Text style={styles.title}>条件</Text>
        <Text style={styles.text}>
          条件はショートカットに写して残します。元のお気に入り条件を変えたり消したりしても変わりません。
        </Text>
        {(favorites?.length ?? 0) > 0 && (
          <CriteriaSection label="お気に入り条件から写す">
            {favorites!.map((favorite) => (
              <CriteriaChip
                key={favorite.id}
                label={favorite.name ?? "名前のない条件"}
                selected={false}
                onPress={() =>
                  patch({
                    criteria: toSearchCriteria(favorite.criteria),
                    name: value.name || (favorite.name ?? "").slice(0, 20),
                  })
                }
              />
            ))}
          </CriteriaSection>
        )}
        <KeywordFields value={value.criteria} onChange={(criteria) => patch({ criteria })} />
        <CriteriaFields
          mode="search"
          recentVisits
          value={value.criteria}
          onChange={(criteria) => patch({ criteria })}
        />

        {count !== undefined && !broken && (
          <Text style={styles.count}>いま選んでいるリストの中で、{count}店が当てはまります</Text>
        )}
        <Button label="保存" onPress={() => void submit()} />
      </ScrollView>
    </KeyboardAvoidingScreen>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    gone: { padding: 24, fontSize: 14, color: c.sub },
    container: { padding: 16, gap: 16 },
    section: { gap: 8 },
    label: { fontSize: 13, fontWeight: "700", color: c.body },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, marginTop: 8 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    count: { fontSize: 13, fontWeight: "700", color: c.body, textAlign: "center" },
  }),
);
