import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text } from "react-native";

import type { Tag } from "@/domain/models";
import { DEFAULT_TAG_COLOR, isTagIconName } from "@/ui/tagIcons";
import { colors, themedStyles } from "@/ui/theme";

interface TagChipProps {
  /** タグのほかジャンル等、名前+アイコン+色を持つものなら表示できる。 */
  tag: Pick<Tag, "name" | "icon" | "color">;
  selected?: boolean;
  /** 条件の「除外」。色だけに頼らず、文字と取り消し線で示す (UX05)。 */
  excluded?: boolean;
  onPress?: () => void;
  size?: "sm" | "md";
}

/**
 * タグ/ジャンルの共通チップ表示。iconがIoniconsプリセット名ならアイコン+色で表示する。
 */
export function TagChip({ tag, selected = false, excluded = false, onPress, size = "md" }: TagChipProps) {
  const color = tag.color ?? DEFAULT_TAG_COLOR;
  const iconSize = size === "sm" ? 12 : 14;

  const icon = excluded ? (
    <Ionicons name="remove-circle" size={iconSize} color={colors.danger} />
  ) : selected ? (
    // 色のほかに印でも選択中と分かるようにする (VIEW02)。
    <Ionicons name="checkmark" size={iconSize} color="#FFFFFF" />
  ) : isTagIconName(tag.icon) ? (
    <Ionicons name={tag.icon} size={iconSize} color={color} />
  ) : null;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      hitSlop={onPress ? 4 : undefined}
      style={[
        styles.chip,
        size === "sm" && styles.chipSm,
        !!onPress && styles.pressable,
        selected && { backgroundColor: color, borderColor: color },
        excluded && styles.excluded,
      ]}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={onPress ? { selected } : undefined}
      accessibilityLabel={excluded ? `${tag.name}、除外` : tag.name}
    >
      {icon}
      <Text
        style={[styles.label, size === "sm" && styles.labelSm, selected && styles.labelSelected]}
      >
        {excluded ? "除外 " : ""}
        <Text style={excluded && styles.struck}>{tag.name}</Text>
      </Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    chipSm: { paddingHorizontal: 10, paddingVertical: 6 },
    pressable: { minHeight: 40 },
    excluded: { borderColor: c.danger, borderStyle: "dashed" },
    struck: { textDecorationLine: "line-through" },
    label: { fontSize: 13, color: c.body, fontWeight: "600" },
    labelSm: { fontSize: 12 },
    // 選択時の地色はタグ固有色(彩度が高い)なので、両モードとも白文字で固定する。
    labelSelected: { color: "#FFFFFF" },
  }),
);
