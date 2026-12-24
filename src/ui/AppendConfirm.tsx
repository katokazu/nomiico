import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { isEmptyAppend, planAppend } from "@/domain/appendPlan";
import { DraftConflictError } from "@/domain/draft";
import type { Draft, Restaurant } from "@/domain/models";
import type { FormLabels, RestaurantFormValues } from "@/domain/restaurantForm";
import { appendToRestaurant, RestaurantConflictError } from "@/services/registration/registration";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { ViewableImage } from "@/ui/ImageViewer";
import { colors, radii, themedStyles } from "@/ui/theme";

/**
 * 既存の店へ足す内容の確認 (docs/specs/drafts.md D7、docs/specs/save-and-browse.md A2)。
 * 足すもの・競合する写真・送らないものを見せてから書き込む。
 */
export function AppendConfirm({
  target,
  source,
  labels,
  draft,
  onDone,
}: {
  target: Restaurant;
  source: RestaurantFormValues;
  labels: FormLabels;
  /** 追記元の下書き。入力途中のフォームからなら省く。 */
  draft?: Draft;
  onDone: (restaurant: Restaurant, draftKept: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const plan = useMemo(() => planAppend(target, source), [target, source]);
  const [replaceImage, setReplaceImage] = useState<boolean | null>(
    plan.image === "conflict" ? null : false,
  );
  const unsent = plan.unsent;
  const labelNames = [
    ...labels.genres.filter((label) => plan.genreIds.includes(label.id)),
    ...labels.areas.filter((label) => plan.areaIds.includes(label.id)),
    ...labels.tags.filter((label) => plan.tagIds.includes(label.id)),
  ].map((label) => label.name);

  const mutation = useSingleMutation({
    lockAfterSuccess: true,
    mutationFn: async (keepDraft: boolean) => ({
      restaurant: await appendToRestaurant(localSqliteRepository, {
        target,
        plan,
        replaceImage: replaceImage === true,
        draft,
        keepDraft,
      }),
      keepDraft,
    }),
    onSuccess: ({ restaurant, keepDraft }) => {
      refreshRestaurantQueries(queryClient);
      onDone(restaurant, keepDraft);
    },
    onError: (error) => {
      refreshRestaurantQueries(queryClient);
      Alert.alert(
        "追加できませんでした",
        error instanceof RestaurantConflictError || error instanceof DraftConflictError
          ? error.message
          : "入力した内容は残っています。もう一度お試しください。",
      );
    },
  });

  const submit = () => {
    if (unsent.length === 0) {
      mutation.mutate(false);
      return;
    }
    const list = unsent.map((item) => `・${item}`).join("\n");
    if (draft) {
      Alert.alert("追加しない内容があります", `${list}\n\n下書きに残しますか？`, [
        { text: "キャンセル", style: "cancel" },
        { text: "破棄して追加", style: "destructive", onPress: () => mutation.mutate(false) },
        { text: "下書きを残す", onPress: () => mutation.mutate(true) },
      ]);
      return;
    }
    Alert.alert("追加しない内容があります", `${list}\n\nこの内容は保存されません。`, [
      { text: "戻る", style: "cancel" },
      { text: "破棄して追加", style: "destructive", onPress: () => mutation.mutate(false) },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View>
        <Text style={styles.label}>追加先</Text>
        <Text style={styles.title}>{target.name}</Text>
        {!!target.address && <Text style={styles.sub}>{target.address}</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>追加する内容</Text>
        {plan.newUrls.map((url) => (
          <Row key={url} label="URL" value={url} />
        ))}
        {!!plan.addedMemo && <Row label="メモの末尾に追加" value={plan.addedMemo} />}
        {!!plan.address && <Row label="住所" value={plan.address} />}
        {!!plan.nickname && <Row label="愛称" value={plan.nickname} />}
        {!!plan.emoji && <Row label="絵文字" value={plan.emoji} />}
        {!!plan.phone && <Row label="電話番号" value={plan.phone} />}
        {labelNames.length > 0 && <Row label="ジャンル・エリア・タグ" value={labelNames.join("、")} />}
        {plan.image === "add" && (
          <View style={styles.row}>
            <Text style={styles.label}>写真 {plan.newPhotos.length}枚</Text>
            <ViewableImage uri={plan.newPhotos[0]?.uri} style={styles.image} />
          </View>
        )}
        {isEmptyAppend(plan) && (
          <Text style={styles.sub}>新しく追加できる内容はありません。すべて登録済みです。</Text>
        )}
      </View>

      {plan.image === "conflict" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>どちらを表紙にしますか？</Text>
          <Text style={styles.sub}>
            新しい写真 {plan.newPhotos.length}枚を追加します。いまの写真も残ります。
          </Text>
          <View style={styles.images}>
            <ImageChoice
              label="いまの写真"
              uri={target.thumbnailUrl}
              selected={replaceImage === false}
              onPress={() => setReplaceImage(false)}
            />
            <ImageChoice
              label="新しい写真"
              uri={plan.newPhotos[0]?.uri}
              selected={replaceImage === true}
              onPress={() => setReplaceImage(true)}
            />
          </View>
        </View>
      )}

      {plan.unsent.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>追加しない内容</Text>
          <Text style={styles.sub}>登録済みのお店の情報を優先します。</Text>
          {plan.unsent.map((item) => (
            <Text key={item} style={styles.value}>
              ・{item}
            </Text>
          ))}
        </View>
      )}

      <Button
        label="このお店に追加"
        icon="add"
        onPress={submit}
        disabled={mutation.isPending || replaceImage === null}
      />
    </ScrollView>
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

function ImageChoice({
  label,
  uri,
  selected,
  onPress,
}: {
  label: string;
  uri?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.imageChoice}>
      <ViewableImage uri={uri} style={styles.image} />
      <Pressable
        style={[styles.choiceButton, selected && styles.choiceSelected]}
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
      >
        <Text style={[styles.choiceText, selected && { color: colors.primaryDark }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 16 },
    title: { fontSize: 20, fontWeight: "800", color: c.ink, marginTop: 2 },
    label: { fontSize: 12, fontWeight: "700", color: c.sub },
    sub: { fontSize: 13, color: c.sub, lineHeight: 19 },
    card: {
      gap: 12,
      padding: 16,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    cardTitle: { fontSize: 15, fontWeight: "800", color: c.ink },
    row: { gap: 3 },
    value: { fontSize: 14, color: c.body, lineHeight: 20 },
    images: { flexDirection: "row", gap: 12 },
    imageChoice: { flex: 1, gap: 8 },
    image: { width: "100%", height: 130, borderRadius: 10, backgroundColor: c.surfaceAlt },
    choiceButton: {
      minHeight: 44,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: c.border,
    },
    choiceSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    choiceText: { fontSize: 14, fontWeight: "700", color: c.body },
  }),
);
