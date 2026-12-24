import type { Ionicons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

import { DRAW_METHOD_LABELS, drawCountLabel } from "@/domain/drawMethod";
import type { Shortcut } from "@/domain/shortcuts";

export function shortcutIcon({ target }: Shortcut): ComponentProps<typeof Ionicons>["name"] {
  return target === "gacha" ? "dice-outline" : "list-outline";
}

export function shortcutTargetLabel({ target, draw }: Shortcut): string {
  if (target === "list" || !draw) return "一覧を開く";
  return `ガチャ・${drawCountLabel(draw.count)}・${DRAW_METHOD_LABELS[draw.method]}`;
}
