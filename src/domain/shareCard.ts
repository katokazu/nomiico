import type { WrappedSnapshot } from "./wrapped";

/**
 * 年間振り返りのシェア画像に載せる内容を決める純粋関数 (docs/specs/annual-review.md #シェア画像)。
 * 画像は端末の外へ出るため、載せる文字をここで全部決め、描画側には店名の有無も含めて
 * この結果だけを渡す。実データに無いことは載せない。
 */
export interface ShareCard {
  year: number;
  /** 集計の期間(例: "1月〜12月"、今年の途中なら "12月24日時点")。 */
  periodLabel: string;
  hero: { lead: string; name: string | null; value: number; unit: string };
  stats: { label: string; value: number; unit: string }[];
  /** 行った月に灯る提灯(index 0 が 1 月)。 */
  litMonths: boolean[];
  lines: { label: string; value: string }[];
}

export interface ShareCardOptions {
  /** お店の名前を載せるか。false なら店名は結果のどこにも入らない。 */
  showNames: boolean;
}

function periodLabel(asOfDate: string | null): string {
  if (!asOfDate) return "1月〜12月";
  const [, month, day] = asOfDate.split("-").map(Number);
  return `${month}月${day}日時点`;
}

/** 記録(訪問)が無い年は画像にするものが無いので null。 */
export function buildShareCard(
  snapshot: WrappedSnapshot,
  { showNames }: ShareCardOptions,
): ShareCard | null {
  if (snapshot.dataLevel === "empty") return null;
  const { review } = snapshot;
  // items は待った日数の長い順。
  const longest = review.dormantVisited.items[0];
  const hero = longest
    ? {
        lead: "眠っていた「行きたい」に、やっと行けた",
        name: showNames ? longest.restaurantName : null,
        value: longest.waitedDays,
        unit: "日越し",
      }
    : { lead: "この年、お店へ行った日は", name: null, value: snapshot.activeDays, unit: "日" };

  const lines: ShareCard["lines"] = [];
  if (review.mostVisited) {
    const { restaurantName, count } = review.mostVisited;
    lines.push({
      label: "一番通ったお店",
      value: showNames ? `${restaurantName} ${count}回` : `${count}回`,
    });
  }
  if (review.topGenres[0]) {
    lines.push({ label: "よく行ったジャンル", value: review.topGenres[0].name });
  }
  if (snapshot.weeklyStreak) {
    lines.push({ label: "続けて行けた週", value: `${snapshot.weeklyStreak.weeks}週` });
  }

  return {
    year: snapshot.year,
    periodLabel: periodLabel(snapshot.asOfDate),
    hero,
    stats: [
      { label: "行った回数", value: review.visitCount, unit: "回" },
      { label: "行ったお店", value: review.visitedRestaurantCount, unit: "店" },
      { label: "新しく保存", value: review.newSavedCount, unit: "店" },
    ],
    litMonths: snapshot.monthlyVisits.map((count) => count > 0),
    lines,
  };
}
