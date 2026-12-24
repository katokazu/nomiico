import { DRAW_WEIGHTS } from "@/config/scoring";

import { calendarDaysSince } from "./localDate";
import type { CandidateFilter, Restaurant } from "./models";
import { buildSuggestionReasons, type ScoredRestaurant } from "./scoring";

/**
 * ガチャの抽選方式と件数 (docs/specs/follow-up/decision.md PICK01〜05)。I/O を持たない純関数。
 * どの方式も、条件に合う店の中での当たりやすさだけを変える。条件や対象の店は変えない。
 */
export const DRAW_METHODS = ["standard", "uniform", "unvisited", "newcomer", "longAgo"] as const;
export type DrawMethod = (typeof DRAW_METHODS)[number];

export const DRAW_COUNTS = [1, 2, 3, 4, 5] as const;
export const MAX_DRAW_COUNT = 5;

export interface DrawSettings {
  count: number;
  method: DrawMethod;
}

export const DEFAULT_DRAW: DrawSettings = { count: 1, method: "standard" };

export const DRAW_METHOD_LABELS: Record<DrawMethod, string> = {
  standard: "おすすめ",
  uniform: "完全ランダム",
  unvisited: "未訪問優先",
  newcomer: "新規開拓",
  longAgo: "久しぶり",
};

export const DRAW_METHOD_DESCRIPTIONS: Record<DrawMethod, string> = {
  standard: "行きたい度や保存してからの日数などで、行きどきのお店が出やすくなります",
  uniform: "条件に合うすべてのお店から、同じ確率で選びます",
  unvisited: "まだ行っていないお店が出やすくなります。行ったお店も出ることがあります",
  newcomer: "最近保存したお店が出やすくなります",
  longAgo: "前回の訪問から時間が経ったお店が出やすくなります",
};

export function drawCountLabel(count: number): string {
  return count === 1 ? "1件おまかせ" : `${count}件から選ぶ`;
}

/** 保存してある指定を読む。件数だけの古い指定(1件/3件)は、標準の方式で元の件数にする。 */
export function resolveDraw(saved: {
  drawMode?: "single" | "triple";
  count?: number;
  method?: string;
}): DrawSettings {
  const legacy = saved.drawMode === "triple" ? 3 : 1;
  const count = saved.count ?? legacy;
  return {
    count: Number.isInteger(count) ? Math.min(Math.max(count, 1), MAX_DRAW_COUNT) : legacy,
    method: DRAW_METHODS.find((method) => method === saved.method) ?? "standard",
  };
}

/** 方式による当たりやすさの倍率。1 なら優先の対象ではない。 */
export function drawBoost(restaurant: Restaurant, method: DrawMethod, now: Date): number {
  switch (method) {
    case "unvisited":
      return restaurant.visited ? 1 : DRAW_WEIGHTS.unvisited;
    case "newcomer": {
      const days = calendarDaysSince(restaurant.createdAt, now);
      if (days === undefined) return 1;
      return DRAW_WEIGHTS.newcomer.find(({ maxDays }) => days <= maxDays)?.times ?? 1;
    }
    case "longAgo": {
      // 未訪問と日付の分からない訪問は、古い訪問とみなさない。
      const days = restaurant.lastVisitedAt && calendarDaysSince(restaurant.lastVisitedAt, now);
      if (typeof days !== "number") return 1;
      return DRAW_WEIGHTS.longAgo.find(({ minDays }) => days >= minDays)?.times ?? 1;
    }
    default:
      return 1;
  }
}

/** 方式に応じた抽選の重みを付ける。標準はスコアのまま、完全ランダムは一律 1。 */
export function applyDrawMethod(
  scored: ScoredRestaurant[],
  method: DrawMethod,
  now: Date,
): ScoredRestaurant[] {
  if (method === "standard") return scored;
  return scored.map((item) => ({
    ...item,
    weight:
      method === "uniform" ? 1 : Math.max(item.score, 0) * drawBoost(item.restaurant, method, now),
  }));
}

/** 優先と条件が食い違っていて、優先の効果が出ないことの説明。 */
export function drawMethodConflict(
  method: DrawMethod,
  filter: Pick<CandidateFilter, "visitedOnly" | "excludeVisited">,
): string | undefined {
  if (method === "unvisited" && filter.visitedOnly) {
    return "「訪問済みのみ」の条件があるため、未訪問の対象はありません。訪問済みのお店から引きます。";
  }
  if (method === "longAgo" && filter.excludeVisited) {
    return "「訪問済みを除く」の条件があるため、久しぶりの対象はありません。まだ行っていないお店から引きます。";
  }
  return undefined;
}

/** 引いた候補の中に、優先の対象が1店も無かったことの説明。 */
export function noBoostNote(
  scored: ScoredRestaurant[],
  method: DrawMethod,
  now: Date,
): string | undefined {
  if (method === "standard" || method === "uniform" || scored.length === 0) return undefined;
  if (scored.some(({ restaurant }) => drawBoost(restaurant, method, now) > 1)) return undefined;
  return {
    unvisited: "未訪問のお店がないため、対象のお店からいつもどおり引きました。",
    newcomer: "最近保存したお店がないため、対象のお店からいつもどおり引きました。",
    longAgo: "前回の訪問から時間が経ったお店がないため、対象のお店からいつもどおり引きました。",
  }[method];
}

/** 提案の理由。実際に使った方式だけを根拠にし、均等抽選では店ごとの理由を作らない。 */
export function buildDrawReasons(item: ScoredRestaurant, method: DrawMethod, now: Date): string[] {
  if (method === "uniform") return ["条件に合うお店から、同じ確率で選びました"];
  const usual = buildSuggestionReasons(item, now);
  if (drawBoost(item.restaurant, method, now) <= 1) return usual;
  const { createdAt, lastVisitedAt } = item.restaurant;
  if (method === "unvisited") {
    const reason = "まだ行っていないお店です";
    return [reason, ...usual.filter((text) => text !== reason)].slice(0, 3);
  }
  const days = calendarDaysSince(method === "newcomer" ? createdAt : lastVisitedAt!, now);
  const reason =
    method === "newcomer"
      ? days === 0
        ? "今日保存したお店です"
        : `${days}日前に保存したお店です`
      : `前回の訪問から${days}日経っています`;
  return [reason, ...usual.filter((text) => !text.startsWith("保存してから"))].slice(0, 3);
}
