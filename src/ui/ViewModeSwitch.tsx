import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import type { RestaurantViewMode } from "@/domain/models";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { colors, themedStyles } from "@/ui/theme";

const MODES: {
  mode: RestaurantViewMode;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
}[] = [
  { mode: "compact", icon: "reorder-four-outline", label: "コンパクト表示" },
  { mode: "normal", icon: "list-outline", label: "通常表示" },
  { mode: "photo", icon: "image-outline", label: "写真中心の表示" },
];

/** 一覧の表示形式の切り替え (docs/specs/save-and-browse.md B5)。保存・探すで共通の設定。 */
export function ViewModeSwitch() {
  const current = usePreferences()?.viewMode ?? "normal";
  const setPreference = useSetPreference();
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {MODES.map(({ mode, icon, label }) => (
        <Pressable
          key={mode}
          style={[styles.item, current === mode && styles.itemOn]}
          onPress={() => void setPreference("viewMode", mode)}
          hitSlop={{ top: 6, bottom: 6 }}
          accessibilityRole="radio"
          accessibilityState={{ checked: current === mode }}
          accessibilityLabel={label}
        >
          <Ionicons
            name={icon}
            size={18}
            color={current === mode ? colors.primaryDark : colors.faint}
          />
        </Pressable>
      ))}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      overflow: "hidden",
    },
    item: { width: 38, height: 32, alignItems: "center", justifyContent: "center" },
    itemOn: { backgroundColor: c.primarySoft },
  }),
);
