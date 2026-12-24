import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { localSqliteRepository } from "@/data/sqlite";
import type { RestaurantList } from "@/domain/models";
import {
  describeSmartCriteria,
  ELAPSED_DAY_OPTIONS,
  normalizeSmartCriteria,
  smartCriteriaConflict,
  smartListNeedsFix,
  type SmartCriteria,
} from "@/domain/smartList";
import { switchActiveList } from "@/services/lists/activeList";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { CriteriaChip, CriteriaFields, CriteriaSection } from "@/ui/CriteriaFields";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { KeywordFields } from "@/ui/KeywordFields";
import { LabelLookFields } from "@/ui/LabelManager";
import { LoadError } from "@/ui/LoadError";
import { DEFAULT_TAG_COLOR, isTagIconName, type TagIconName } from "@/ui/tagIcons";
import { colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useDiscardGuard } from "@/ui/useDiscardGuard";
import { useListContext } from "@/ui/useListContext";

/** 条件で店が集まるリストの作成と編集 (docs/specs/follow-up/pins-and-personalization.md PLUS01)。 */
export default function SmartListScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, isError, refetch } = useQuery({
    queryKey: ["lists", "all"],
    queryFn: () => localSqliteRepository.lists.listLists(),
  });
  if (isError && !data) return <LoadError onRetry={() => void refetch()} />;
  if (!data) return <ActivityIndicator style={styles.screen} />;
  const existing = data.find((list) => list.id === id && list.smart);
  if (id && !existing) return <Text style={styles.gone}>このリストは削除されています。</Text>;
  return <SmartListForm existing={existing} />;
}

function SmartListForm({ existing }: { existing?: RestaurantList }) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const lookups = useCriteriaLookups();
  const { activeList } = useListContext();
  const [baseline] = useState(() => ({
    name: existing?.name ?? "",
    icon: isTagIconName(existing?.icon) ? existing.icon : undefined,
    color: existing?.color ?? DEFAULT_TAG_COLOR,
    criteria: existing?.smart?.criteria ?? {},
  }));
  const [value, setValue] = useState<{
    name: string;
    icon?: TagIconName;
    color: string;
    criteria: SmartCriteria;
  }>(baseline);
  const { criteria } = value;
  const setCriteria = (next: SmartCriteria) =>
    setValue((current) => ({ ...current, criteria: next }));
  const toggleDays = (key: "savedDaysMin" | "lastVisitDaysMin", days: number) =>
    setCriteria({ ...criteria, [key]: criteria[key] === days ? undefined : days });
  const leave = useDiscardGuard({ dirty: JSON.stringify(value) !== JSON.stringify(baseline) });

  const conflict = smartCriteriaConflict(criteria);
  const broken = smartListNeedsFix({ criteria }, lookups);
  const { data: count } = useQuery({
    queryKey: ["restaurants", "smartCount", normalizeSmartCriteria(criteria)],
    queryFn: () => localSqliteRepository.lists.countSmartMatches({ criteria }),
  });

  const save = useSingleMutation<RestaurantList>({
    lockAfterSuccess: true,
    mutationFn: () => {
      const { name, icon, color } = value;
      return existing
        ? localSqliteRepository.lists.updateList(existing.id, { name, icon, color, criteria })
        : localSqliteRepository.lists.createList(name, icon, color, criteria);
    },
    onSuccess: async (saved) => {
      // 選んでいるリストの条件が変わると、対象の店・通知・ウィジェットがすべて変わる。
      if (activeList?.id === saved.id) await switchActiveList(queryClient, saved.id);
      else await queryClient.invalidateQueries({ queryKey: ["lists"] });
      leave(() => {
        router.back();
        showToast(
          `「${saved.name}」を保存しました`,
          activeList?.id === saved.id
            ? []
            : [
                {
                  label: "切り替える",
                  onPress: () => void switchActiveList(queryClient, saved.id),
                },
              ],
        );
      });
    },
    onError: () =>
      Alert.alert("保存できませんでした", "同じ名前のリストがないか確認してください。"),
  });
  const remove = useSingleMutation<void>({
    lockAfterSuccess: true,
    mutationFn: () => localSqliteRepository.lists.deleteList(existing!.id),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      leave(() => router.back());
    },
    onError: () => Alert.alert("削除できませんでした", "もう一度お試しください。"),
  });

  const submit = () => {
    if (!value.name.trim() || broken) {
      Alert.alert(
        "保存できません",
        broken
          ? "削除したラベルが条件に残っています。外してから保存してください。"
          : "名前を入力してください。",
      );
      return;
    }
    const summary = describeSmartCriteria(criteria, lookups) || "条件なし（全店舗）";
    Alert.alert(`「${value.name.trim()}」を保存しますか？`, `${summary}\n\nいま${count ?? 0}店が当てはまります。`, [
      { text: "キャンセル", style: "cancel" },
      { text: "保存", onPress: () => save.mutate() },
    ]);
  };

  const confirmRemove = () =>
    Alert.alert(
      `「${existing!.name}」を削除しますか？`,
      activeList?.id === existing!.id
        ? "お店は消えません。いま選んでいるリストなので、削除すると「すべて」に戻ります。"
        : "お店は消えません。",
      [
        { text: "キャンセル", style: "cancel" },
        { text: "削除", style: "destructive", onPress: () => remove.mutate() },
      ],
    );

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      <Stack.Screen
        options={{ title: existing ? "スマートリストを編集" : "スマートリストを作る" }}
      />
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {existing?.smart?.unreadable && (
          <Text style={styles.warning}>
            保存されていた条件を読めませんでした。お店は1件も出ない状態で止めています。条件を選び直してください。
          </Text>
        )}
        <TextInput
          style={styles.input}
          value={value.name}
          onChangeText={(name) => setValue((current) => ({ ...current, name }))}
          placeholder="名前（例: 寝かせている未訪問）"
          placeholderTextColor={colors.faint}
          accessibilityLabel="リストの名前"
          maxLength={30}
        />

        <Text style={styles.title}>日にちの条件</Text>
        <CriteriaSection label="保存してから">
          {ELAPSED_DAY_OPTIONS.map((days) => (
            <CriteriaChip
              key={days}
              label={`${days}日以上`}
              selected={criteria.savedDaysMin === days}
              onPress={() => toggleDays("savedDaysMin", days)}
            />
          ))}
          <CriteriaChip
            label="今月保存した"
            selected={!!criteria.savedThisMonth}
            onPress={() =>
              setCriteria({ ...criteria, savedThisMonth: criteria.savedThisMonth ? undefined : true })
            }
          />
        </CriteriaSection>
        <CriteriaSection label="最後に行ってから">
          {ELAPSED_DAY_OPTIONS.map((days) => (
            <CriteriaChip
              key={days}
              label={`${days}日以上`}
              selected={criteria.lastVisitDaysMin === days}
              onPress={() => toggleDays("lastVisitDaysMin", days)}
            />
          ))}
        </CriteriaSection>
        {!!criteria.lastVisitDaysMin && (
          <Text style={styles.text}>まだ行っていないお店と、行った日が分からないお店は入りません。</Text>
        )}

        <Text style={styles.title}>お店の条件</Text>
        <KeywordFields value={criteria} onChange={setCriteria} />
        <CriteriaFields mode="decision" value={criteria} onChange={setCriteria} />

        <Text style={styles.title}>見た目</Text>
        <LabelLookFields
          icon={value.icon}
          color={value.color}
          onChangeIcon={(icon) => setValue((current) => ({ ...current, icon }))}
          onChangeColor={(color) => setValue((current) => ({ ...current, color }))}
        />

        <View style={styles.summary}>
          <Text style={styles.count}>
            {broken ? "要修正" : `いま${count ?? "…"}店が当てはまります`}
          </Text>
          <Text style={styles.text}>
            {describeSmartCriteria(criteria, lookups) || "条件なし（全店舗）"}
          </Text>
          {conflict && <Text style={styles.warning}>{conflict}</Text>}
        </View>
        <Button label="保存" onPress={submit} disabled={save.isPending} />
        {existing && (
          <Button
            label="このリストを削除"
            variant="secondary"
            icon="trash-outline"
            onPress={confirmRemove}
            disabled={remove.isPending}
          />
        )}
      </ScrollView>
    </KeyboardAvoidingScreen>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    gone: { padding: 24, fontSize: 14, color: c.sub },
    container: { padding: 16, gap: 14 },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, marginTop: 8 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    warning: { fontSize: 13, lineHeight: 19, fontWeight: "700", color: c.danger },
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
    summary: { gap: 4, padding: 14, borderRadius: radii.md, backgroundColor: c.surfaceAlt },
    count: { fontSize: 16, fontWeight: "800", color: c.ink },
  }),
);
