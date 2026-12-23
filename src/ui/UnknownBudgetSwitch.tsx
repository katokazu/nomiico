import { StyleSheet, Switch, Text, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

/** 予算の上限を選んだときだけ出す、予算を入れていない店の扱い (docs/specs/choice-and-visit.md G10)。 */
export function UnknownBudgetSwitch({
  excluded,
  onChange,
}: {
  excluded: boolean;
  onChange: (excluded: true | undefined) => void;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>予算未設定も含める</Text>
      <Switch
        value={!excluded}
        onValueChange={(include) => onChange(include ? undefined : true)}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.surface}
        accessibilityLabel="予算未設定も含める"
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: {
      width: "100%",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: 44,
    },
    label: { fontSize: 14, color: c.body },
  }),
);
