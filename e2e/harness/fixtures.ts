import {
  WRAPPED_ACHIEVEMENT_TIERS,
  WRAPPED_DECIDING_MAX_MS,
  WRAPPED_LIGHT_MIN_VISITS,
  WRAPPED_STREAK_MIN_WEEKS,
} from "@/config/annualReview";
import type { AnnualReviewVisit } from "@/domain/annualReview";
import { buildWrappedSnapshot, type WrappedDecisionSession } from "@/domain/wrapped";

/** 検証ページの固定データ。実在の店・利用者のものではない。集計は本物の関数を通す。 */
const at = (month: number, day: number, hour = 19) =>
  new Date(2026, month - 1, day, hour).toISOString();

const SHOPS = {
  sakana: { name: "炭火と地魚の店 ひなたぼっこ 駅前本店", savedAt: new Date(2025, 0, 10) },
  ramen: { name: "麺や そら", savedAt: new Date(2026, 0, 3) },
  curry: { name: "喫茶とカレー 木もれ日", savedAt: new Date(2025, 10, 1) },
  soba: { name: "そば処 ふくろう", savedAt: new Date(2026, 1, 1) },
  bar: { name: "酒場 とまり木", savedAt: new Date(2026, 3, 1) },
  bread: { name: "パンの店 こむぎ", savedAt: new Date(2026, 4, 1) },
};
type Shop = keyof typeof SHOPS;

const FULL: [Shop, number, number][] = [
  ["ramen", 1, 9],
  ["ramen", 2, 14],
  ["soba", 2, 20],
  ["curry", 3, 7],
  ["ramen", 4, 3],
  ["bar", 5, 1],
  ["bread", 5, 9],
  ["ramen", 5, 15],
  ["bar", 5, 22],
  ["soba", 5, 22],
  ["ramen", 5, 30],
  ["bar", 7, 18],
  ["sakana", 9, 12],
  ["ramen", 10, 4],
  ["curry", 11, 23],
  ["bar", 12, 19],
];

const LONG = Array.from({ length: 53 }, (_, week): [Shop, number, number] => {
  const date = new Date(2026, 0, 1 + week * 7);
  return ["ramen", date.getMonth() + 1, date.getDate()];
});

function snapshot(
  rows: [Shop, number, number][],
  sessions: WrappedDecisionSession[],
  labels: string[],
) {
  const visits = rows.map(([shop, month, day], index): AnnualReviewVisit => ({
    visitId: `v${index}`,
    restaurantId: shop,
    restaurantName: SHOPS[shop].name,
    restaurantCreatedAt: SHOPS[shop].savedAt.toISOString(),
    visitedAt: at(month, day),
    decisionSessionId: index < sessions.length ? sessions[index].id : undefined,
  }));
  const firstVisitAtByRestaurant: Record<string, string> = {};
  for (const visit of visits) firstVisitAtByRestaurant[visit.restaurantId] ??= visit.visitedAt;
  const top = (prefix: string, names: string[]) =>
    names.map((name, index) => ({ id: `${prefix}${index}`, name, count: 6 - index * 2 }));
  return buildWrappedSnapshot(
    {
      review: {
        year: 2026,
        visits,
        firstVisitAtByRestaurant,
        newSavedCount: rows.length > 0 ? 14 : 0,
        topGenres: top("g", labels),
        topAreas: top(
          "a",
          labels.length > 0 ? ["中目黒", "神保町", "清澄白河・門前仲町のあたり"] : [],
        ),
      },
      decisionSessions: sessions,
    },
    {
      now: new Date(2026, 11, 23, 12),
      timeZone: "Asia/Tokyo",
      dormantDays: 90,
      dormantLimit: 3,
      photoLimit: 9,
      lightMinVisits: WRAPPED_LIGHT_MIN_VISITS,
      decidingMaxMs: WRAPPED_DECIDING_MAX_MS,
      streakMinWeeks: WRAPPED_STREAK_MIN_WEEKS,
      achievementTiers: WRAPPED_ACHIEVEMENT_TIERS,
    },
  );
}

const MODES = ["gacha", "gacha", "gacha", "swipe", "swipe", "vote"] as const;
const SESSIONS = MODES.map((mode, index): WrappedDecisionSession => {
  const start = new Date(2026, 4, index + 1, 18);
  return {
    id: `s${index}`,
    mode,
    createdAt: start.toISOString(),
    completedAt: new Date(start.getTime() + (index + 1) * 200_000).toISOString(),
  };
});

export const fixtures = {
  full: snapshot(FULL, SESSIONS, ["ラーメン", "居酒屋", "喫茶店"]),
  light: snapshot(FULL.slice(0, 2), [], []),
  empty: snapshot([], [], []),
  /** 1 年間毎週行った人。提灯やカレンダーが最も多く並ぶ。 */
  weekly: snapshot(LONG, SESSIONS, ["ラーメン"]),
};
export type FixtureName = keyof typeof fixtures;
