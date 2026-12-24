import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import {
  BulkEditStaleError,
  countBulkChanges,
  isEmptyBulkEdit,
  planBulkEdit,
  reverseBulkChanges,
  type BulkChange,
  type BulkEdit,
  type BulkField,
  type BulkLabelMode,
} from "@/domain/bulkEdit";
import {
  NORMAL_PIN_ID,
  PIN_RELEASE_KINDS,
  PIN_RELEASE_LABELS,
  resolvePinRelease,
} from "@/domain/pins";
import { PRICE_RANGE_OPTIONS } from "@/domain/priceRange";
import { refreshPinQueries, usePinTypes } from "@/state/pins";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useFormLabels } from "@/state/useFormLabels";
import { useSingleMutation } from "@/state/useSingleMutation";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { CriteriaChip } from "@/ui/CriteriaFields";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

const FIELD_LABELS: Record<BulkField, string> = {
  genreIds: "ジャンル",
  tagIds: "タグ・シーン",
  areaIds: "エリア",
  listIds: "リスト",
  priceRange: "予算",
  desireLevel: "行きたい度",
  visited: "訪問済み",
  pins: "ピン",
};

const MODES: { mode: BulkLabelMode | undefined; label: string }[] = [
  { mode: undefined, label: "変更しない" },
  { mode: "add", label: "追加" },
  { mode: "replace", label: "置き換え" },
  { mode: "remove", label: "外す" },
];

/** 選んだ店の情報をまとめて変える (UX08)。開くときだけ描画する。 */
export function BulkEditSheet({
  ids,
  showLists,
  onDone,
  onClose,
}: {
  ids: string[];
  showLists: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const labels = useFormLabels();
  const pinTypes = usePinTypes();
  const [edit, setEdit] = useState<BulkEdit>({});
  /** 確認中の差分。null なら編集中。 */
  const [changes, setChanges] = useState<BulkChange[] | null>(null);
  const [notice, setNotice] = useState<string>();
  const { data: targets } = useQuery({
    queryKey: ["restaurants", "bulkEdit", ids],
    queryFn: () => localSqliteRepository.restaurants.findByIds(ids),
  });
  const set = (patch: Partial<BulkEdit>) => setEdit((current) => ({ ...current, ...patch }));

  /** いまのDBの内容から差分を作る。選んだあとに消えた店は対象から外して知らせる。 */
  const makePlan = async () => {
    const restaurants = await localSqliteRepository.restaurants.findByIds(ids);
    return {
      changes: planBulkEdit(restaurants, edit, new Date().toISOString()),
      gone: ids.length - restaurants.length,
    };
  };
  const refresh = () => {
    refreshRestaurantQueries(queryClient);
    refreshPinQueries(queryClient);
  };
  const review = useSingleMutation<Awaited<ReturnType<typeof makePlan>>, void>({
    mutationFn: makePlan,
    onSuccess: (plan) => {
      setNotice(
        plan.gone > 0 ? `${plan.gone}件は削除されているため、対象から外しました。` : undefined,
      );
      setChanges(plan.changes);
    },
    onError: () => Alert.alert("確認できませんでした", "もう一度お試しください。"),
  });
  const undo = async (applied: BulkChange[]) => {
    try {
      await localSqliteRepository.transaction(() =>
        localSqliteRepository.bulkEdits.apply(reverseBulkChanges(applied)),
      );
      showToast("一括編集を取り消しました");
    } catch (error) {
      Alert.alert(
        "取り消せませんでした",
        error instanceof BulkEditStaleError
          ? "そのあとに内容が変わったお店があります。いまの内容を残しています。"
          : "内容は変わっていません。",
      );
    }
    refresh();
  };
  const apply = useSingleMutation<void, BulkChange[]>({
    mutationFn: (target) =>
      localSqliteRepository.transaction(() => localSqliteRepository.bulkEdits.apply(target)),
    onSuccess: (_result, applied) => {
      refresh();
      onDone();
      showToast(`${applied.length}件を変更しました`, [
        { label: "取り消す", onPress: () => void undo(applied) },
      ]);
    },
    onError: async (error) => {
      if (!(error instanceof BulkEditStaleError)) {
        Alert.alert("変更できませんでした", "どのお店も変わっていません。もう一度お試しください。");
        return;
      }
      refresh();
      try {
        const plan = await makePlan();
        setChanges(plan.changes);
        setNotice(
          "確認中に内容が変わったお店があります。差分を作り直したので、もう一度確認してください。",
        );
      } catch {
        setChanges(null);
      }
    },
  });

  if (changes) {
    return (
      <BottomSheet visible title="変更の確認" onClose={onClose}>
        {!!notice && <Text style={styles.notice}>{notice}</Text>}
        <Text style={styles.label}>
          {changes.length > 0
            ? `選んだ${ids.length}件のうち、${changes.length}件が変わります`
            : "変わるお店はありません"}
        </Text>
        {countBulkChanges(changes).map(({ field, count }) => (
          <Text key={field} style={styles.text}>
            {FIELD_LABELS[field]}：{count}件
          </Text>
        ))}
        {changes.length > 0 && (
          <Text style={styles.text}>
            {changes
              .slice(0, 5)
              .map(({ name }) => name)
              .join("、")}
            {changes.length > 5 ? ` ほか${changes.length - 5}件` : ""}
          </Text>
        )}
        {edit.visited !== undefined && (
          <Text style={styles.text}>訪問記録・訪問日・訪問回数は変わりません。</Text>
        )}
        {changes.length > 0 && (
          <Button
            label={`${changes.length}件を変更する`}
            onPress={() => apply.mutate(changes)}
            disabled={apply.isPending}
          />
        )}
        <Button
          label="選び直す"
          variant="secondary"
          onPress={() => setChanges(null)}
          disabled={apply.isPending}
        />
      </BottomSheet>
    );
  }

  const labelSection = (key: "genres" | "areas" | "tags", field: BulkField) => {
    const current = edit[key];
    const all = labels[key];
    if (all.length === 0) return null;
    return (
      <View style={styles.section}>
        <Text style={styles.label}>{FIELD_LABELS[field]}</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {MODES.map(({ mode, label }) => (
            <CriteriaChip
              key={label}
              role="radio"
              label={label}
              selected={current?.mode === mode}
              onPress={() => set({ [key]: mode && { mode, ids: current?.ids ?? [] } })}
            />
          ))}
        </View>
        {current && (
          <View style={styles.chips}>
            {all.map((label) => (
              <TagChip
                key={label.id}
                tag={label}
                selected={current.ids.includes(label.id)}
                onPress={() => set({ [key]: { ...current, ids: toggle(current.ids, label.id) } })}
              />
            ))}
          </View>
        )}
        {current?.mode === "replace" && (
          <Text style={styles.text}>
            {current.ids.length > 0
              ? "いま付いているものを外し、選んだものだけにします。"
              : "何も選ばなければ、すべて外します。"}
          </Text>
        )}
      </View>
    );
  };

  return (
    <BottomSheet visible title={`${ids.length}件をまとめて編集`} onClose={onClose}>
      {labelSection("genres", "genreIds")}
      {labelSection("areas", "areaIds")}
      {labelSection("tags", "tagIds")}

      <View style={styles.section}>
        <Text style={styles.label}>予算</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {[
            { value: undefined, label: "変更しない" },
            ...PRICE_RANGE_OPTIONS,
            { value: null, label: "指定なしに戻す" },
          ].map(({ value, label }) => (
            <CriteriaChip
              key={label}
              role="radio"
              label={label}
              selected={edit.priceRange === value}
              onPress={() => set({ priceRange: value })}
            />
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>行きたい度</Text>
        <View style={[styles.chips, styles.middle]}>
          <CriteriaChip
            label="変更しない"
            role="radio"
            selected={edit.desireLevel === undefined}
            onPress={() => set({ desireLevel: undefined })}
          />
          <StarRating
            value={edit.desireLevel ?? 0}
            symbol="walk"
            onChange={(desireLevel) => set({ desireLevel })}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>訪問済み</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {[
            { value: undefined, label: "変更しない" },
            { value: true, label: "訪問済みにする" },
            { value: false, label: "未訪問にする" },
          ].map(({ value, label }) => (
            <CriteriaChip
              key={label}
              role="radio"
              label={label}
              selected={edit.visited === value}
              onPress={() => set({ visited: value })}
            />
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>ピン</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {MODES.filter(({ mode }) => mode !== "replace").map(({ mode, label }) => (
            <CriteriaChip
              key={label}
              role="radio"
              label={label}
              selected={edit.pins?.mode === mode}
              onPress={() =>
                set({
                  pins:
                    mode && mode !== "replace"
                      ? { mode, ids: edit.pins?.ids ?? [], release: { kind: "manual" } }
                      : undefined,
                })
              }
            />
          ))}
        </View>
        {edit.pins && (
          <View style={styles.chips}>
            {[{ id: NORMAL_PIN_ID, name: "通常ピン" }, ...(pinTypes ?? [])].map(({ id, name }) => (
              <CriteriaChip
                key={id}
                label={name}
                selected={edit.pins!.ids.includes(id)}
                onPress={() => set({ pins: { ...edit.pins!, ids: toggle(edit.pins!.ids, id) } })}
              />
            ))}
          </View>
        )}
        {edit.pins?.mode === "add" && (
          <>
            <Text style={styles.text}>外れるとき（すでに付いているピンにも当てます）</Text>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {PIN_RELEASE_KINDS.filter((kind) => kind !== "date").map((kind) => (
                <CriteriaChip
                  key={kind}
                  role="radio"
                  label={PIN_RELEASE_LABELS[kind]}
                  selected={edit.pins!.release.kind === kind}
                  onPress={() =>
                    set({ pins: { ...edit.pins!, release: resolvePinRelease(kind, new Date()) } })
                  }
                />
              ))}
            </View>
          </>
        )}
      </View>

      {showLists && labels.lists.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.label}>リストに追加</Text>
          <View style={styles.chips}>
            {labels.lists.map((list) => (
              <TagChip
                key={list.id}
                tag={list}
                selected={!!edit.lists?.ids.includes(list.id)}
                onPress={() =>
                  set({ lists: { mode: "add", ids: toggle(edit.lists?.ids ?? [], list.id) } })
                }
              />
            ))}
          </View>
        </View>
      )}

      <Button
        label="変更を確認する"
        onPress={() => review.mutate()}
        disabled={!targets || review.isPending || isEmptyBulkEdit(edit)}
      />
    </BottomSheet>
  );
}

function toggle(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    section: { gap: 8 },
    label: { fontSize: 14, fontWeight: "700", color: c.body },
    text: { fontSize: 13, color: c.sub, lineHeight: 19 },
    notice: {
      fontSize: 13,
      lineHeight: 19,
      color: c.ink,
      backgroundColor: c.goldSoft,
      padding: 10,
    },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    middle: { alignItems: "center" },
  }),
);
