import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { LabelManager, type LabelItem } from "@/ui/LabelManager";
import { themedStyles } from "@/ui/theme";
import type { TagIconName } from "@/ui/tagIcons";

type Kind = "genre" | "area" | "tag";
const TABS: { kind: Kind; label: string }[] = [
  { kind: "genre", label: "ジャンル" },
  { kind: "area", label: "エリア" },
  { kind: "tag", label: "タグ" },
];

export default function OrganizeScreen() {
  const [kind, setKind] = useState<Kind>("genre");
  return (
    <>
      <Stack.Screen options={{ title: "ラベルの整理" }} />
      <View style={styles.container}>
        <View style={styles.tabs}>
          {TABS.map((tab) => (
            <Pressable
              key={tab.kind}
              style={[styles.tab, kind === tab.kind && styles.tabOn]}
              onPress={() => setKind(tab.kind)}
            >
              <Text style={[styles.tabLabel, kind === tab.kind && styles.tabLabelOn]}>
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
          {kind === "genre" && <GenreManager />}
          {kind === "area" && <AreaManager />}
          {kind === "tag" && <TagManager />}
        </ScrollView>
      </View>
    </>
  );
}

function useLabelInvalidate(keys: string[]) {
  const queryClient = useQueryClient();
  return () => keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
}

const NOUNS: Record<Kind, string> = { genre: "ジャンル", area: "エリア", tag: "タグ" };

async function confirmDelete(kind: Kind, item: LabelItem, run: () => void) {
  const noun = NOUNS[kind];
  // 条件の確認に失敗しても、削除そのものは選べるようにする。
  const usages = await localSqliteRepository.conditions.listUsages(kind, item.id).catch(() => []);
  const names = usages.map(({ name }) => `「${name}」`).join("、");
  const affected = names
    ? `\n\n${names}で使っています。削除すると、条件を直すまでお店が見つからなくなります。`
    : "";
  const body =
    item.restaurantCount > 0
      ? `この${noun}は${item.restaurantCount}店舗に付いています。削除すると、その${item.restaurantCount}店舗すべてから外れます。元に戻せません。`
      : `まだどの店舗にも付いていません。削除しますか？`;
  Alert.alert(`「${item.name}」を削除`, body + affected, [
    { text: "キャンセル", style: "cancel" },
    { text: "削除", style: "destructive", onPress: run },
  ]);
}

function GenreManager() {
  const invalidate = useLabelInvalidate(["genres", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["genres", "withCounts"],
    queryFn: () => localSqliteRepository.genres.listGenresWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.genres.createGenre(d.name, d.icon, d.color),
    onSuccess: invalidate,
    onError: () => {
      Alert.alert("追加できませんでした", "同じ名前がないか確認してください。");
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.genres.updateGenre(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.genres.deleteGenre(id),
    onSuccess: invalidate,
  });
  return (
    <LabelManager
      kind="genre"
      noun="ジャンル"
      items={data ?? []}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => void confirmDelete("genre", item, () => remove.mutate(item.id))}
    />
  );
}

function AreaManager() {
  const invalidate = useLabelInvalidate(["areas", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["areas", "withCounts"],
    queryFn: () => localSqliteRepository.areas.listAreasWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.areas.createArea(d.name, d.icon, d.color),
    onSuccess: invalidate,
    onError: () => {
      Alert.alert("追加できませんでした", "同じ名前がないか確認してください。");
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.areas.updateArea(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.areas.deleteArea(id),
    onSuccess: invalidate,
  });
  return (
    <LabelManager
      kind="area"
      noun="エリア"
      items={data ?? []}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => void confirmDelete("area", item, () => remove.mutate(item.id))}
    />
  );
}

function TagManager() {
  const invalidate = useLabelInvalidate(["tags", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["tags", "withCounts"],
    queryFn: () => localSqliteRepository.tags.listTagsWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.tags.createTag(d.name, "custom", d.icon, d.color),
    onSuccess: invalidate,
    onError: () => {
      Alert.alert("追加できませんでした", "同じ名前がないか確認してください。");
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.tags.updateTag(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.tags.deleteTag(id),
    onSuccess: invalidate,
  });
  // シーンタグを先に、その他を後に並べる。
  const items = [...(data ?? [])].sort(
    (a, b) => Number(b.category === "situation") - Number(a.category === "situation"),
  );
  return (
    <LabelManager
      kind="tag"
      noun="タグ"
      items={items}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => void confirmDelete("tag", item, () => remove.mutate(item.id))}
    />
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1 },
    tabs: { flexDirection: "row", gap: 8, padding: 16 },
    tab: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: "center",
    },
    tabOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    tabLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    tabLabelOn: { color: c.primaryDark },
    body: { padding: 16, paddingTop: 0, gap: 10 },
  }),
);
