import type { ComponentProps } from "react";
import type { Ionicons } from "@expo/vector-icons";

/**
 * タグのアイコン/色のプリセットカタログ。
 * アイコンは自由入力をやめ、Ionicons20種からの選択制にする(色を自由に付けられるため)。
 * 旧データ(絵文字等の自由文字列)はTagChip側でテキスト表示にフォールバックする。
 */

export type TagIconName = ComponentProps<typeof Ionicons>["name"];

export const TAG_ICON_OPTIONS: TagIconName[] = [
  "restaurant",
  "fast-food",
  "pizza",
  "fish",
  "flame",
  "beer",
  "wine",
  "cafe",
  "ice-cream",
  "leaf",
  "heart",
  "star",
  "sparkles",
  "trophy",
  "gift",
  "people",
  "home",
  "briefcase",
  "train",
  "moon",
];

export const TAG_COLOR_OPTIONS = [
  "#EF4444", // red
  "#F97316", // orange
  "#F59E0B", // amber
  "#10B981", // emerald
  "#14B8A6", // teal
  "#3B82F6", // blue
  "#6366F1", // indigo
  "#8B5CF6", // violet
  "#EC4899", // pink
  "#64748B", // slate
];

export const DEFAULT_TAG_COLOR = "#3B82F6";

/** DBのicon文字列がIoniconsプリセットか判定する(falseなら旧データの絵文字等)。 */
export function isTagIconName(icon: string | undefined): icon is TagIconName {
  return !!icon && (TAG_ICON_OPTIONS as string[]).includes(icon);
}
