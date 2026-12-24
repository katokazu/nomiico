import { DRAW_METHOD_LABELS } from "@/domain/drawMethod";
import type { DecisionHistoryEntry } from "@/domain/models";

/** 決定履歴の「決め方」。導入前の行は入口も方式も分からないので、言い切らない。 */
export function decisionMethodLabel(
  entry: Pick<
    DecisionHistoryEntry,
    "mode" | "origin" | "drawMethod" | "drawCount" | "participantCount"
  >,
): string {
  if (entry.origin === "today") return "今日の一店";
  if (entry.origin === "detail") return "お店の詳細から";
  switch (entry.mode) {
    case "gacha":
      if (!entry.drawMethod) return "ガチャまたは今日の一店";
      return [
        "ガチャ",
        entry.drawCount ? `${entry.drawCount}件` : "",
        DRAW_METHOD_LABELS[entry.drawMethod],
      ]
        .filter(Boolean)
        .join("・");
    case "swipe":
      return "スワイプ";
    case "roulette":
      return "ルーレット";
    case "vote":
    case "ranking":
      return [
        "みんなで",
        entry.mode === "vote" ? "投票" : "順位",
        entry.participantCount ? `${entry.participantCount}人` : "",
      ]
        .filter(Boolean)
        .join("・");
    default:
      return "決定";
  }
}
