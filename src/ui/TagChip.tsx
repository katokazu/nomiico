import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text } from "react-native";

import type { Tag } from "@/domain/models";
import { DEFAULT_TAG_COLOR, isTagIconName } from "@/ui/tagIcons";

interface TagChipProps {
  /** タグのほかジャンル等、名前+アイコン+色を持つものなら表示できる。 */
  tag: Pick<Tag, "name" | "icon" | "color">;
  selected?: boolean;
  onPress?: () => void;
  size?: "sm" | "md";
}

/**
 * タグ/ジャンルの共通チップ表示。iconがIoniconsプリセット名ならアイコン+色で、
 * 旧データ(絵文字等)はテキストのまま表示する。
 */
export function TagChip({ tag, selected = false, onPress, size = "md" }: TagChipProps) {
  const color = tag.color ?? DEFAULT_TAG_COLOR;
  const iconSize = size === "sm" ? 12 : 14;

  const icon = isTagIconName(tag.icon) ? (
    <Ionicons name={tag.icon} size={iconSize} color={selected ? "#FFFFFF" : color} />
  ) : tag.icon ? (
    <Text style={{ fontSize: iconSize }}>{tag.icon}</Text>
  ) : null;

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.chip,
        size === "sm" && styles.chipSm,
        selected && { backgroundColor: color, borderColor: color },
      ]}
    >
      {icon}
      <Text
        style={[styles.label, size === "sm" && styles.labelSm, selected && styles.labelSelected]}
      >
        {tag.name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipSm: { paddingHorizontal: 10, paddingVertical: 6 },
  label: { fontSize: 13, color: "#374151", fontWeight: "600" },
  labelSm: { fontSize: 12 },
  labelSelected: { color: "#FFFFFF" },
});
