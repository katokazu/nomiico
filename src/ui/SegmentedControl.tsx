import { Pressable, StyleSheet, Text, View } from "react-native";

import { themedStyles } from "@/ui/theme";

/** 画面の中身を切り替える横並びの選択。 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.root} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            style={[styles.item, selected && styles.on]}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
          >
            <Text style={[styles.label, selected && styles.onLabel]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { flexDirection: "row", padding: 4, borderRadius: 12, backgroundColor: c.surfaceAlt },
    item: {
      flex: 1,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 9,
    },
    on: { backgroundColor: c.surface },
    label: { fontSize: 14, fontWeight: "700", color: c.sub, textAlign: "center" },
    onLabel: { color: c.primaryDark },
  }),
);
