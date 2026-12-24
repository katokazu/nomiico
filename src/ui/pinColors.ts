import type { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

import { DEFAULT_PIN_ICON, type PinColor, type PinType } from "@/domain/pins";
import { colors, getThemeMode } from "@/ui/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

/** ピンの形。色だけに頼らず見分けられるよう、輪郭の違うものを並べる。 */
export const PIN_ICONS: { name: IconName; label: string }[] = [
  { name: "pin", label: "ピン" },
  { name: "flag", label: "旗" },
  { name: "heart", label: "ハート" },
  { name: "star", label: "星" },
  { name: "alarm", label: "時計" },
  { name: "people", label: "人" },
  { name: "beer", label: "ジョッキ" },
  { name: "call", label: "電話" },
  { name: "gift", label: "贈り物" },
  { name: "pause", label: "保留" },
];

const LIGHT: Record<PinColor, string> = {
  red: "#C62828",
  orange: "#C75000",
  yellow: "#8F6B00",
  green: "#1B7F3B",
  blue: "#1F5FBF",
  purple: "#7B3FB5",
  black: "#2B2B2B",
};

const DARK: Record<PinColor, string> = {
  red: "#FF7B72",
  orange: "#FF9E57",
  yellow: "#F2CC4B",
  green: "#5CCB7D",
  blue: "#79AEFF",
  purple: "#C795F5",
  black: "#E4E0DA",
};

/** 種類の色。通常ピン(undefined)はアプリの基調色を使う。 */
export function pinColor(color: PinColor | undefined): string {
  if (!color) return colors.primary;
  return (getThemeMode() === "dark" ? DARK : LIGHT)[color];
}

export function pinIcon(type: Pick<PinType, "icon"> | undefined): IconName {
  return PIN_ICONS.find(({ name }) => name === type?.icon)?.name ?? DEFAULT_PIN_ICON;
}
