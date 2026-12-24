import { StyleSheet, Text, TextInput, View } from "react-native";

import { CriteriaChip } from "@/ui/CriteriaFields";
import { colors, themedStyles } from "@/ui/theme";

interface Keyword {
  nameQuery?: string;
  searchScope?: "all";
}

/** 保存する条件に入れる文字と、その範囲。探すタブの検索バーと同じ意味。 */
export function KeywordFields<T extends Keyword>({
  value,
  onChange,
}: {
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.root}>
      <Text style={styles.label}>キーワード</Text>
      <TextInput
        style={styles.input}
        value={value.nameQuery ?? ""}
        onChangeText={(text) => onChange({ ...value, nameQuery: text || undefined })}
        placeholder="指定なし"
        placeholderTextColor={colors.faint}
        accessibilityLabel="キーワード"
        autoCorrect={false}
      />
      {!!value.nameQuery?.trim() && (
        <View style={styles.scopes} accessibilityRole="radiogroup">
          <CriteriaChip
            label="店名のみ"
            role="radio"
            selected={value.searchScope !== "all"}
            onPress={() => onChange({ ...value, searchScope: undefined })}
          />
          <CriteriaChip
            label="すべての項目"
            role="radio"
            selected={value.searchScope === "all"}
            onPress={() => onChange({ ...value, searchScope: "all" })}
          />
        </View>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { gap: 8 },
    label: { fontSize: 13, fontWeight: "700", color: c.body },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    scopes: { flexDirection: "row", gap: 8 },
  }),
);
