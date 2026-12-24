import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import {
  LabelMergeConflictError,
  type LabelMergeResolutions,
  type MergeableLabelKind,
} from "@/domain/labelMerge";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { CriteriaChip } from "@/ui/CriteriaFields";
import type { LabelItem } from "@/ui/LabelManager";
import { TagChip } from "@/ui/TagChip";
import { themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/** 同じ種類のラベルを1つにまとめる (UX07)。影響を見せてから確定する。 */
export function LabelMergeSheet({
  kind,
  noun,
  source,
  items,
  onClose,
}: {
  kind: MergeableLabelKind;
  noun: string;
  /** 統合元。まとめると消える。 */
  source: LabelItem;
  items: LabelItem[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<LabelItem | null>(null);
  const [resolutions, setResolutions] = useState<LabelMergeResolutions>({});
  const { data: preview, isError } = useQuery({
    queryKey: ["labelMerge", kind, source.id, target?.id],
    queryFn: () => localSqliteRepository.conditions.previewLabelMerge(kind, source.id, target!.id),
    enabled: !!target,
    // 確認のたびに、いまの内容から数え直す。
    gcTime: 0,
  });
  const merge = useSingleMutation<void, LabelItem>({
    mutationFn: (to) =>
      localSqliteRepository.transaction(() =>
        localSqliteRepository.conditions.mergeLabels(kind, source.id, to.id, resolutions),
      ),
    onSuccess: (_result, to) => {
      refreshRestaurantQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["savedSearches"] });
      showToast(`「${source.name}」を「${to.name}」にまとめました`);
      onClose();
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: ["labelMerge"] });
      Alert.alert(
        "まとめられませんでした",
        error instanceof LabelMergeConflictError
          ? `「${error.conditionName}」で、含むと除外のどちらを残すか選んでください。何も変わっていません。`
          : "何も変わっていません。もう一度お試しください。",
      );
    },
  });

  if (!target) {
    return (
      <BottomSheet visible title={`「${source.name}」をまとめる先`} onClose={onClose}>
        <Text style={styles.text}>
          残す{noun}を選んでください。「{source.name}」は消えます。
        </Text>
        <View style={styles.chips}>
          {items
            .filter(({ id }) => id !== source.id)
            .map((item) => (
              <TagChip key={item.id} tag={item} onPress={() => setTarget(item)} />
            ))}
        </View>
      </BottomSheet>
    );
  }

  const unresolved = preview?.conflicts.some(({ key }) => !resolutions[key]) ?? true;
  return (
    <BottomSheet
      visible
      title={`「${source.name}」を「${target.name}」にまとめる`}
      onClose={onClose}
    >
      {isError && <Text style={styles.text}>影響を確認できませんでした。</Text>}
      {preview && (
        <>
          <Text style={styles.text}>
            {preview.restaurantCount}件のお店の「{source.name}」が「{target.name}」に変わります。
            {preview.alreadyBoth > 0
              ? `両方付いている${preview.alreadyBoth}件は、1つにまとまります。`
              : ""}
          </Text>
          {preview.usages.length > 0 && (
            <Text style={styles.text}>
              条件も付け替えます：{preview.usages.map(({ name }) => `「${name}」`).join("、")}
            </Text>
          )}
          {preview.templateNames.length > 0 && (
            <Text style={styles.text}>
              登録画面も付け替えます：{preview.templateNames.join("、")}
            </Text>
          )}
          {preview.draftCount > 0 && (
            <Text style={styles.text}>「あとで整理」の{preview.draftCount}件も付け替えます。</Text>
          )}
          {preview.droppedHistory > 0 && (
            <Text style={styles.text}>
              検索履歴の{preview.droppedHistory}件は、条件が成り立たなくなるため消えます。
            </Text>
          )}
          {preview.conflicts.map(({ key, name }) => (
            <View key={key} style={styles.conflict}>
              <Text style={styles.conflictText}>
                「{name}」は「{target.name}
                」を含むと除外の両方に指定することになります。どちらを残しますか？
              </Text>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {(["include", "exclude"] as const).map((keep) => (
                  <CriteriaChip
                    key={keep}
                    role="radio"
                    label={keep === "include" ? "含むを残す" : "除外を残す"}
                    selected={resolutions[key] === keep}
                    onPress={() => setResolutions((current) => ({ ...current, [key]: keep }))}
                  />
                ))}
              </View>
            </View>
          ))}
          <Text style={styles.text}>これまでの決定の記録は変わりません。元に戻せません。</Text>
          <Button
            label="まとめる"
            onPress={() => merge.mutate(target)}
            disabled={unresolved || merge.isPending}
          />
        </>
      )}
      <Button
        label="選び直す"
        variant="secondary"
        onPress={() => {
          setTarget(null);
          setResolutions({});
        }}
        disabled={merge.isPending}
      />
    </BottomSheet>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    text: { fontSize: 13, color: c.sub, lineHeight: 19 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    conflict: { gap: 8, padding: 12, borderRadius: 10, backgroundColor: c.goldSoft },
    conflictText: { fontSize: 13, lineHeight: 19, color: c.ink },
  }),
);
