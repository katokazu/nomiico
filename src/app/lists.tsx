import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { describeSmartCriteria, smartListNeedsFix } from "@/domain/smartList";
import { showProUpsell } from "@/services/entitlement/upsell";
import { switchActiveList } from "@/services/lists/activeList";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { Button } from "@/ui/Button";
import { LabelManager, type LabelItem } from "@/ui/LabelManager";
import { listIcon } from "@/ui/ListSwitcher";
import { LoadError } from "@/ui/LoadError";
import { DEFAULT_TAG_COLOR, type TagIconName } from "@/ui/tagIcons";
import { colors, themedStyles } from "@/ui/theme";
import { useListContext } from "@/ui/useListContext";

/**
 * リストの整理 (docs/specs/lists.md #作成・編集)。作成・改名・アイコン/色の変更・削除。
 * ラベルの整理と同じ編集 UI を使う。作成・編集は Pro。Pro でなくなっても一覧は見られ、
 * 切り替え(ヘッダーのチップ)は続けられる。リストを消しても店は消えない。
 */
export default function ListsScreen() {
  const queryClient = useQueryClient();
  const { isPro, activeList } = useListContext();
  const lookups = useCriteriaLookups();
  const { data, isError, refetch } = useQuery({
    queryKey: ["lists", "withCounts"],
    queryFn: () => localSqliteRepository.lists.listListsWithCounts(),
  });
  const items: LabelItem[] = (data ?? []).filter((list) => !list.smart).map((list) => ({ ...list, isSystem: false }));

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["lists"] });
    queryClient.invalidateQueries({ queryKey: ["restaurants"] });
  };

  const create = useMutation({
    mutationFn: async (d: { name: string; icon?: TagIconName; color: string }) => {
      const created = await localSqliteRepository.lists.createList(d.name, d.icon, d.color);
      return created;
    },
    onSuccess: (created) => {
      invalidate();
      // 作ってすぐ使えるよう、切り替えるかを尋ねる(勝手には切り替えない)。
      Alert.alert(`「${created.name}」を作りました`, "このリストに切り替えますか？", [
        { text: "あとで", style: "cancel" },
        { text: "切り替える", onPress: () => void switchActiveList(queryClient, created.id) },
      ]);
    },
    onError: () => Alert.alert("作れませんでした", "同じ名前のリストがないか確認してください。"),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.lists.updateList(v.id, v.patch),
    onSuccess: invalidate,
    onError: () =>
      Alert.alert("保存できませんでした", "同じ名前のリストがないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.lists.deleteList(id),
    // 選んでいたリストを消すと「すべて」に戻るため、一覧・候補もまとめて取り直す。
    onSuccess: () => queryClient.invalidateQueries(),
  });

  const confirmDelete = (item: LabelItem) => {
    const isActive = activeList?.id === item.id;
    const body = [
      item.restaurantCount > 0
        ? `${item.restaurantCount}店舗がこのリストに入っています。リストを削除しても、お店は消えません（リストから外れるだけです）。`
        : "まだお店が入っていません。",
      isActive ? "いま選んでいるリストなので、削除すると「すべて」に戻ります。" : null,
    ]
      .filter(Boolean)
      .join("\n");
    Alert.alert(`「${item.name}」を削除`, body, [
      { text: "キャンセル", style: "cancel" },
      { text: "削除", style: "destructive", onPress: () => remove.mutate(item.id) },
    ]);
  };

  const smartLists = (data ?? []).filter((list) => list.smart);

  if (isError && !data) return <LoadError onRetry={() => void refetch()} />;

  return (
    <>
      <Stack.Screen options={{ title: "リストの整理" }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
        <Text style={styles.lead}>
          {"「京都旅行」「会社近く」のように、決めたい場所や状況ごとにリストを作れます。ホーム・保存・探すの上にあるチップで切り替えると、今日の一店・決定モード・通知がそのリストの店だけになります。"}
        </Text>
        {isPro ? (
          <LabelManager
            noun="リスト"
            items={items}
            busy={create.isPending || update.isPending || remove.isPending}
            onCreate={(d) => create.mutate(d)}
            onUpdate={(id, patch) => update.mutate({ id, patch })}
            onDelete={confirmDelete}
          />
        ) : (
          <>
            <Text style={styles.locked}>
              リストの作成・編集は Pro の機能です。作ったリストへの切り替えは、Pro
              でなくても続けて使えます。
            </Text>
            <Button
              label="Pro でリストを使う"
              icon="sparkles-outline"
              onPress={() => showProUpsell("lists")}
            />
            {items.map((item) => (
              <Text key={item.id} style={styles.readonlyRow}>
                {item.name}（{item.restaurantCount}店舗）
              </Text>
            ))}
          </>
        )}

        <Text style={styles.title}>スマートリスト</Text>
        <Text style={styles.lead}>
          条件に合うお店が自動で集まるリストです。登録や編集、行った記録、日にちの経過で中身が変わります。
        </Text>
        <Button
          label="スマートリストを作る"
          icon="funnel-outline"
          variant="secondary"
          onPress={() => router.push("/smart-list")}
        />
        {smartLists.map((list) => (
          <Pressable
            key={list.id}
            style={styles.smartRow}
            onPress={() => router.push({ pathname: "/smart-list", params: { id: list.id } })}
            accessibilityRole="button"
          >
            <Ionicons name={listIcon(list)} size={20} color={list.color ?? DEFAULT_TAG_COLOR} />
            <View style={styles.smartText}>
              <Text style={styles.smartName}>{list.name}</Text>
              {smartListNeedsFix(list.smart!, lookups) ? (
                <Text style={styles.fix}>要修正：条件を直すまで、お店は出ません</Text>
              ) : (
                <Text style={styles.condition}>
                  {describeSmartCriteria(list.smart!.criteria, lookups) || "条件なし（全店舗）"}
                </Text>
              )}
            </View>
            <Text style={styles.condition}>{list.restaurantCount}店舗</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.faint} />
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    body: { padding: 16, gap: 12 },
    lead: { fontSize: 13, color: c.sub, lineHeight: 20 },
    locked: { fontSize: 14, color: c.body, lineHeight: 21 },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, marginTop: 12 },
    smartRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    smartText: { flex: 1, gap: 2 },
    smartName: { fontSize: 15, fontWeight: "700", color: c.ink },
    condition: { fontSize: 12, lineHeight: 18, color: c.sub },
    fix: { fontSize: 12, fontWeight: "700", color: c.danger },
    readonlyRow: { fontSize: 14, color: c.body, paddingVertical: 6 },
  }),
);
