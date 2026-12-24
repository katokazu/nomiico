import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  DRAW_COUNTS,
  DRAW_METHOD_DESCRIPTIONS,
  DRAW_METHOD_LABELS,
  DRAW_METHODS,
  drawMethodConflict,
  type DrawSettings,
} from "@/domain/drawMethod";
import type { CandidateFilter } from "@/domain/models";
import { themedStyles } from "@/ui/theme";

/** ガチャの件数と選び方 (docs/specs/follow-up/decision.md PICK01〜05)。方式は1つだけ選ぶ。 */
export function DrawSettingsFields({
  value,
  filter,
  onChange,
}: {
  value: DrawSettings;
  filter: CandidateFilter;
  onChange: (value: DrawSettings) => void;
}) {
  const conflict = drawMethodConflict(value.method, filter);
  return (
    <View style={styles.root}>
      <Text style={styles.label}>引く件数</Text>
      <View style={styles.counts} accessibilityRole="radiogroup">
        {DRAW_COUNTS.map((count) => {
          const selected = value.count === count;
          return (
            <Pressable
              key={count}
              style={[styles.count, selected && styles.on]}
              onPress={() => onChange({ ...value, count })}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${count}件`}
            >
              <Text style={[styles.countText, selected && styles.onText]}>{count}件</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>
        {value.count === 1
          ? "1件おまかせ。その場で1店に決めます"
          : `${value.count}件を引いて、最後は自分で選びます`}
      </Text>

      <Text style={styles.label}>選び方</Text>
      <View style={styles.methods} accessibilityRole="radiogroup">
        {DRAW_METHODS.map((method) => {
          const selected = value.method === method;
          return (
            <Pressable
              key={method}
              style={[styles.method, selected && styles.on]}
              onPress={() => onChange({ ...value, method })}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityHint={DRAW_METHOD_DESCRIPTIONS[method]}
            >
              <Text style={[styles.methodText, selected && styles.onText]}>
                {DRAW_METHOD_LABELS[method]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>{DRAW_METHOD_DESCRIPTIONS[value.method]}</Text>
      {conflict && <Text style={styles.conflict}>{conflict}</Text>}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { gap: 8 },
    label: { fontSize: 13, fontWeight: "700", color: c.body },
    counts: { flexDirection: "row", gap: 8 },
    count: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.surface,
    },
    countText: { fontSize: 15, fontWeight: "700", color: c.sub },
    methods: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    method: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 14,
      borderWidth: 1.5,
      borderColor: c.border,
      borderRadius: 999,
      backgroundColor: c.surface,
    },
    methodText: { fontSize: 14, fontWeight: "700", color: c.sub },
    on: { borderColor: c.primary, backgroundColor: c.primarySoft },
    onText: { color: c.primaryDark },
    note: { fontSize: 12, color: c.sub, lineHeight: 18 },
    conflict: { fontSize: 13, color: c.primaryDark, lineHeight: 19 },
  }),
);
