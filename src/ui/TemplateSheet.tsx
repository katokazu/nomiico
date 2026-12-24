import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import {
  applyPreset,
  diffPreset,
  type FormTemplate,
  type PresetDiff,
  type PresetKey,
} from "@/domain/formPresets";
import { priceRangeLabel } from "@/domain/priceRange";
import type { FormLabels, RestaurantFormValues } from "@/domain/restaurantForm";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";

/** 登録テンプレートを選び、いまの入力との違いを確かめてから入れる (UX02)。 */
export function TemplateSheet({
  templates,
  values,
  labels,
  touched,
  onApply,
  onClose,
}: {
  templates: FormTemplate[];
  values: RestaurantFormValues;
  labels: FormLabels;
  touched: ReadonlySet<PresetKey>;
  onApply: (values: RestaurantFormValues) => void;
  onClose: () => void;
}) {
  const [template, setTemplate] = useState<FormTemplate | null>(
    templates.length === 1 ? templates[0] : null,
  );
  const [overwrite, setOverwrite] = useState<ReadonlySet<PresetKey>>(new Set());

  if (!template) {
    return (
      <BottomSheet visible title="テンプレートを選ぶ" onClose={onClose}>
        {templates.map((item) => (
          <Button
            key={item.id}
            label={item.name}
            variant="secondary"
            onPress={() => setTemplate(item)}
          />
        ))}
      </BottomSheet>
    );
  }

  const { diffs, missing } = diffPreset(values, template.preset, labels, touched);
  const toggle = (key: PresetKey) =>
    setOverwrite((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const applied = diffs.filter((diff) => !diff.conflict || overwrite.has(diff.key));

  return (
    <BottomSheet visible title={`「${template.name}」を使う`} onClose={onClose}>
      {diffs.length === 0 && (
        <Text style={styles.text}>いまの入力から変わるところはありません。</Text>
      )}
      {diffs.map((diff) =>
        diff.conflict ? (
          <Pressable
            key={diff.key}
            style={styles.row}
            onPress={() => toggle(diff.key)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: overwrite.has(diff.key) }}
          >
            <Ionicons
              name={overwrite.has(diff.key) ? "checkbox" : "square-outline"}
              size={22}
              color={overwrite.has(diff.key) ? colors.primary : colors.sub}
            />
            <View style={styles.flex}>
              <Text style={styles.label}>{diff.label}を置き換える</Text>
              <Text style={styles.text}>
                {show(diff, diff.current) || "（空欄）"} → {show(diff, diff.next)}
              </Text>
            </View>
          </Pressable>
        ) : (
          <View key={diff.key} style={styles.row}>
            <Ionicons name="add-circle-outline" size={22} color={colors.success} />
            <View style={styles.flex}>
              <Text style={styles.label}>{diff.label}を入れる</Text>
              <Text style={styles.text}>{show(diff, diff.next)}</Text>
            </View>
          </View>
        ),
      )}
      {diffs.some((diff) => diff.conflict) && (
        <Text style={styles.text}>入力済みの項目は、選んだものだけを置き換えます。</Text>
      )}
      {missing.length > 0 && (
        <Text style={styles.text}>削除された項目は入れません：{missing.join("、")}</Text>
      )}
      <Button
        label={applied.length > 0 ? `${applied.length}項目を入れる` : "閉じる"}
        onPress={() =>
          applied.length > 0 ? onApply(applyPreset(values, diffs, overwrite)) : onClose()
        }
      />
    </BottomSheet>
  );
}

function show(diff: PresetDiff, value: string): string {
  return diff.key === "priceRange" ? (priceRangeLabel(value) ?? value) : value;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
    flex: { flex: 1 },
    label: { fontSize: 14, fontWeight: "700", color: c.ink },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
  }),
);
