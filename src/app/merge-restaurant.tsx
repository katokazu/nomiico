import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { planMerge, unusedPhoto, type MergeChoices, type MergeSide } from "@/domain/mergePlan";
import type { Restaurant } from "@/domain/models";
import { rescheduleReminders } from "@/services/notifications/runtime";
import {
  ActiveDecisionError,
  mergeRestaurants,
  unrecordedVisitCount,
} from "@/services/registration/mergeRestaurants";
import { RestaurantConflictError } from "@/services/registration/registration";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { ViewableImage } from "@/ui/ImageViewer";
import { LoadError } from "@/ui/LoadError";
import { RestaurantPicker } from "@/ui/RestaurantPicker";
import { radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/**
 * 登録済みの2店をまとめる (docs/specs/save-and-browse.md A3)。
 * 相手を選び、残す店・食い違う値・引き継ぐ記録を確かめてから確定する。戻れば何も変わらない。
 */
export default function MergeRestaurantScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [otherId, setOtherId] = useState<string | null>(null);
  /** 開いた元の店ではなく、選んだ相手の方を残すか。 */
  const [keepOther, setKeepOther] = useState(false);

  const pairQuery = useQuery({
    queryKey: ["restaurants", "merge", id, otherId],
    queryFn: async () => {
      const { restaurants, merges } = localSqliteRepository;
      const load = async (restaurantId: string) => {
        const restaurant = await restaurants.findById(restaurantId);
        return restaurant && { restaurant, refs: await merges.getReferences(restaurantId) };
      };
      return { opened: await load(id), other: otherId ? await load(otherId) : null };
    },
    refetchOnMount: "always",
  });

  if (pairQuery.isError) return <LoadError onRetry={() => void pairQuery.refetch()} />;
  if (!pairQuery.data) return <View style={styles.screen} />;
  const { opened, other } = pairQuery.data;
  if (!opened) {
    return (
      <View style={styles.center}>
        <Text style={styles.sub}>このお店は見つかりませんでした。</Text>
        <Button label="閉じる" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  if (!other) {
    return (
      <View style={styles.screen}>
        <Stack.Screen options={{ headerRight: undefined }} />
        <Text style={styles.lead}>「{opened.restaurant.name}」とまとめるお店を選んでください。</Text>
        <RestaurantPicker
          label="まとめるお店を検索"
          excludeId={id}
          onPick={(restaurant) => setOtherId(restaurant.id)}
        />
      </View>
    );
  }

  const [keep, drop] = keepOther ? [other, opened] : [opened, other];
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => setOtherId(null)} hitSlop={10} accessibilityRole="button">
              <Text style={styles.headerAction}>選び直す</Text>
            </Pressable>
          ),
        }}
      />
      <MergeConfirm
        // 残す店を替えたり、別の画面で店が変わったりしたら、選択も作り直す。
        key={`${keep.restaurant.id}:${keep.restaurant.updatedAt}:${drop.restaurant.updatedAt}`}
        openedId={id}
        keep={keep}
        drop={drop}
        onSwap={() => setKeepOther((current) => !current)}
      />
    </>
  );
}

interface MergeTarget {
  restaurant: Restaurant;
  refs: { visits: number; decisions: number };
}

function MergeConfirm({
  openedId,
  keep: { restaurant: keep, refs: keepRefs },
  drop: { restaurant: drop, refs: dropRefs },
  onSwap,
}: {
  openedId: string;
  keep: MergeTarget;
  drop: MergeTarget;
  onSwap: () => void;
}) {
  const queryClient = useQueryClient();
  const [choices, setChoices] = useState<MergeChoices>({});
  const [keepUnrecordedVisits, setKeepUnrecordedVisits] = useState(true);
  const plan = planMerge(keep, drop);
  const photo = unusedPhoto(keep, drop, plan, choices);

  const recorded = keepRefs.visits + dropRefs.visits;
  const unrecorded =
    unrecordedVisitCount(keep, keepRefs.visits) + unrecordedVisitCount(drop, dropRefs.visits);
  const added = (key: "tags" | "genres" | "areas" | "lists") =>
    drop[key].filter((label) => !keep[key].some((item) => item.id === label.id));
  const addedLabels = [...added("genres"), ...added("areas"), ...added("tags")];
  const addedLists = added("lists");

  const mutation = useSingleMutation<Restaurant, boolean>({
    lockAfterSuccess: true,
    mutationFn: (cancelActive) =>
      mergeRestaurants(localSqliteRepository, {
        keep,
        drop,
        choices,
        keepUnrecordedVisits,
        cancelActive,
      }),
    onSuccess: (merged) => {
      refreshRestaurantQueries(queryClient);
      refreshVisitQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      // 予約済みの通知が、なくなった店を開かないように作り直す。
      void rescheduleReminders();
      router.back();
      // 開いた元の店をまとめた場合は、下にある詳細画面も残った店に差し替える。
      if (merged.id !== openedId) {
        router.replace({ pathname: "/restaurant/[id]", params: { id: merged.id } });
      }
      showToast(`「${merged.name}」にまとめました`);
    },
    onError: (error) => {
      if (error instanceof ActiveDecisionError) {
        Alert.alert("途中の抽選があります", `${error.message}抽選をやめて、まとめますか？`, [
          { text: "キャンセル", style: "cancel" },
          { text: "抽選をやめて続ける", onPress: () => mutation.mutate(true) },
        ]);
        return;
      }
      refreshRestaurantQueries(queryClient);
      Alert.alert(
        "まとめられませんでした",
        error instanceof RestaurantConflictError
          ? error.message
          : "どちらのお店も元のまま残っています。もう一度お試しください。",
      );
    },
  });

  const confirm = () =>
    Alert.alert(
      `「${keep.name}」にまとめますか？`,
      `「${drop.name}」はなくなり、訪問の記録やURLは「${keep.name}」に移ります。この操作は取り消せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        { text: "まとめる", style: "destructive", onPress: () => mutation.mutate(false) },
      ],
    );

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.label}>残すお店</Text>
        <StoreSummary restaurant={keep} visits={keepRefs.visits} />
        <Text style={styles.label}>まとめるお店（なくなります）</Text>
        <StoreSummary restaurant={drop} visits={dropRefs.visits} />
        <Button label="残すお店を入れ替える" icon="swap-vertical" variant="secondary" onPress={onSwap} />
      </View>

      {plan.conflicts.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>どちらの内容を使いますか？</Text>
          {plan.conflicts.map(({ field, label, ...values }) => (
            <View key={field} style={styles.field}>
              <Text style={styles.label}>{label}</Text>
              <View style={styles.options}>
                {(["keep", "drop"] as const).map((side) => (
                  <Choice
                    key={side}
                    label={field === "thumbnailUrl" ? "この写真" : values[side]}
                    imageUri={
                      field === "thumbnailUrl"
                        ? (side === "keep" ? keep : drop).thumbnailUrl
                        : undefined
                    }
                    accessibilityLabel={`${label}、${sideLabel(side)}の${values[side] || "写真"}`}
                    selected={(choices[field] ?? "keep") === side}
                    onPress={() => setChoices((current) => ({ ...current, [field]: side }))}
                  />
                ))}
              </View>
            </View>
          ))}
          {photo && (
            <Text style={styles.sub}>選ばなかった写真は消さずに「あとで整理」へ移します。</Text>
          )}
        </View>
      )}

      {unrecorded > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>訪問回数の数え方</Text>
          <Text style={styles.sub}>
            記録は{recorded}件ですが、日付の記録がない訪問が{unrecorded}回分あります。
          </Text>
          <View style={styles.options}>
            <Choice
              label={`合わせて${recorded + unrecorded}回`}
              selected={keepUnrecordedVisits}
              onPress={() => setKeepUnrecordedVisits(true)}
            />
            <Choice
              label={`記録だけの${recorded}回`}
              selected={!keepUnrecordedVisits}
              onPress={() => setKeepUnrecordedVisits(false)}
            />
          </View>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>まとめたあとに残るもの</Text>
        <Row label="訪問の記録" value={`${recorded}件（写真・メモも残ります）`} />
        {keepRefs.decisions + dropRefs.decisions > 0 && (
          <Row label="決めた履歴" value={`${keepRefs.decisions + dropRefs.decisions}件`} />
        )}
        {plan.newUrls.map((url) => (
          <Row key={url} label="追加されるURL" value={url} />
        ))}
        {addedLabels.length > 0 && (
          <Row
            label="追加されるジャンル・エリア・タグ"
            value={addedLabels.map((label) => label.name).join("、")}
          />
        )}
        {addedLists.length > 0 && (
          <Row label="追加されるリスト" value={addedLists.map((list) => list.name).join("、")} />
        )}
        {!!plan.memo && <Row label="メモ" value={plan.memo} />}
      </View>

      <Button
        label="この内容でまとめる"
        icon="git-merge-outline"
        onPress={confirm}
        disabled={mutation.isPending}
      />
    </ScrollView>
  );
}

function sideLabel(side: MergeSide): string {
  return side === "keep" ? "残すお店" : "まとめるお店";
}

function StoreSummary({ restaurant, visits }: { restaurant: Restaurant; visits: number }) {
  return (
    <View>
      <Text style={styles.title}>{restaurant.name}</Text>
      {/* 同じ店名の別支店をまとめないよう、住所を必ず見せる。 */}
      <Text style={styles.sub}>{restaurant.address || "住所は未登録"}</Text>
      <Text style={styles.sub}>訪問の記録 {visits}件</Text>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function Choice({
  label,
  imageUri,
  accessibilityLabel = label,
  selected,
  onPress,
}: {
  label: string;
  imageUri?: string;
  accessibilityLabel?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.choice}>
      {!!imageUri && <ViewableImage uri={imageUri} style={styles.image} />}
      <Pressable
        style={[styles.choiceButton, selected && styles.choiceSelected]}
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={accessibilityLabel}
      >
        <Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 20 },
    lead: { fontSize: 14, color: c.body, lineHeight: 21, paddingHorizontal: 20, paddingTop: 20 },
    headerAction: { fontSize: 14, fontWeight: "700", color: c.primary },
    container: { padding: 20, gap: 16, paddingBottom: 40 },
    card: {
      gap: 12,
      padding: 16,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    cardTitle: { fontSize: 15, fontWeight: "800", color: c.ink },
    title: { fontSize: 17, fontWeight: "800", color: c.ink },
    label: { fontSize: 12, fontWeight: "700", color: c.sub },
    sub: { fontSize: 13, color: c.sub, lineHeight: 19 },
    row: { gap: 3 },
    value: { fontSize: 14, color: c.body, lineHeight: 20 },
    field: { gap: 6 },
    options: { flexDirection: "row", gap: 10 },
    choice: { flex: 1, gap: 8 },
    image: { width: "100%", height: 120, borderRadius: 10, backgroundColor: c.surfaceAlt },
    choiceButton: {
      flexGrow: 1,
      minHeight: 44,
      justifyContent: "center",
      padding: 10,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: c.border,
    },
    choiceSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    choiceText: { fontSize: 14, fontWeight: "700", color: c.body, textAlign: "center" },
    choiceTextSelected: { color: c.primaryDark },
  }),
);
