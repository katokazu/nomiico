import { useMemo } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

interface SearchableOptionInputProps {
  value: string;
  onChange: (value: string) => void;
  options: string[]; // 既存値+プリセットの候補
  placeholder?: string;
  maxSuggestions?: number;
}

/**
 * 検索と追加を兼ねる単一値入力(ジャンル/エリア用)。
 * 入力がそのまま値であり検索語でもある。候補は入力に部分一致するものを提示し、
 * タップで確定、一致が無ければ入力値がそのまま新しい値になる。
 */
export function SearchableOptionInput({
  value,
  onChange,
  options,
  placeholder,
  maxSuggestions = 12,
}: SearchableOptionInputProps) {
  const suggestions = useMemo(() => {
    const query = value.trim();
    const unique = [...new Set(options.filter(Boolean))];
    const matched = query
      ? unique.filter((option) => option.includes(query))
      : unique;
    return matched.slice(0, maxSuggestions);
  }, [options, value, maxSuggestions]);

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
      />
      {suggestions.length > 0 && (
        <View style={styles.chips}>
          {suggestions.map((option) => {
            const selected = option === value.trim();
            return (
              <Pressable
                key={option}
                onPress={() => onChange(selected ? "" : option)}
                style={[styles.chip, selected && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 8,
      backgroundColor: c.surface,
    },
    chipOn: { backgroundColor: c.primary, borderColor: c.primary },
    chipLabel: { fontSize: 13, color: c.body },
    chipLabelOn: { color: c.onPrimary, fontWeight: "600" },
  }),
);
