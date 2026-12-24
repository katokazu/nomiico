import { Pressable, StyleSheet, Text } from "react-native";

import type { RelaxSuggestion } from "@/domain/criteriaParts";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/** 0件のときに、条件を1つ外した件数を示す。押した条件だけを外し、元に戻せる (QUICK06)。 */
export function RelaxSuggestions<T>({
  suggestions,
  current,
  onChange,
}: {
  suggestions: RelaxSuggestion<T>[];
  current: T;
  onChange: (next: T) => void;
}) {
  return suggestions.map(({ label, count, next }) => (
    <Pressable
      key={label}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.primarySoft }]}
      onPress={() => {
        onChange(next);
        showToast(`「${label}」の条件を外しました`, [
          { label: "元に戻す", onPress: () => onChange(current) },
        ]);
      }}
      accessibilityRole="button"
    >
      <Text style={styles.text}>
        「{label}」を外すと{count}店
      </Text>
    </Pressable>
  ));
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: {
      alignSelf: "stretch",
      minHeight: 44,
      justifyContent: "center",
      backgroundColor: c.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    text: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
