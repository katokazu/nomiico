import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import type { FormPreset } from "@/domain/formPresets";
import type { DraftLabel } from "@/domain/models";
import { PRICE_RANGE_OPTIONS } from "@/domain/priceRange";
import { DEFAULT_DESIRE_LEVEL } from "@/domain/restaurantForm";
import { useFormLabels } from "@/state/useFormLabels";
import { CriteriaChip } from "@/ui/CriteriaFields";
import { StarRating } from "@/ui/StarRating";
import { colors, radii, themedStyles } from "@/ui/theme";

/** 初期値とテンプレートの値の編集 (UX01・UX02)。店に固有の項目は扱わない。 */
export function PresetEditor({
  value,
  onChange,
  showLists,
}: {
  value: FormPreset;
  onChange: (value: FormPreset) => void;
  showLists: boolean;
}) {
  const labels = useFormLabels();
  const [memo, setMemo] = useState(value.memo ?? "");
  const set = (patch: Partial<FormPreset>) => onChange({ ...value, ...patch });
  const chips = (key: "genres" | "areas" | "tags" | "lists", title: string, all: DraftLabel[]) => {
    const picked = value[key] ?? [];
    const missing = picked.filter((label) => !all.some((item) => item.id === label.id));
    if (all.length + missing.length === 0) return null;
    return (
      <View style={styles.field}>
        <Text style={styles.label}>{title}</Text>
        <View style={styles.chips}>
          {[...all, ...missing].map(({ id, name }) => {
            const selected = picked.some((label) => label.id === id);
            const deleted = missing.some((label) => label.id === id);
            return (
              <CriteriaChip
                key={id}
                label={deleted ? `${name}（削除済み）` : name}
                selected={selected}
                onPress={() =>
                  set({
                    [key]: selected
                      ? picked.filter((label) => label.id !== id)
                      : [...picked, { id, name }],
                  })
                }
              />
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {chips("areas", "エリア", labels.areas)}
      {chips("genres", "ジャンル", labels.genres)}
      <View style={styles.field}>
        <Text style={styles.label}>予算</Text>
        <View style={styles.chips}>
          {PRICE_RANGE_OPTIONS.map((option) => {
            const selected = value.priceRange === option.value;
            return (
              <CriteriaChip
                key={option.value}
                label={option.label}
                selected={selected}
                onPress={() => set({ priceRange: selected ? undefined : option.value })}
              />
            );
          })}
        </View>
      </View>
      {chips("tags", "シーン・タグ", labels.tags)}
      {showLists && chips("lists", "リスト", labels.lists)}
      <View style={styles.field}>
        <Text style={styles.label}>行きたい度</Text>
        <StarRating
          value={value.desireLevel ?? DEFAULT_DESIRE_LEVEL}
          symbol="walk"
          onChange={(desireLevel) =>
            set({ desireLevel: desireLevel === DEFAULT_DESIRE_LEVEL ? undefined : desireLevel })
          }
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>メモ</Text>
        <TextInput
          style={styles.memo}
          value={memo}
          onChangeText={setMemo}
          onEndEditing={() => set({ memo: memo.trim() || undefined })}
          onBlur={() => set({ memo: memo.trim() || undefined })}
          placeholder="例: 混む時間・おすすめ・誰と"
          placeholderTextColor={colors.faint}
          accessibilityLabel="メモのひな形"
          multiline
        />
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 18 },
    field: { gap: 8 },
    label: { fontSize: 14, fontWeight: "700", color: c.body },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    memo: {
      minHeight: 72,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      padding: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
      textAlignVertical: "top",
    },
  }),
);
