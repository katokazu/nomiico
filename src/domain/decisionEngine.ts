import { REROLL_DECAY_FACTOR } from "@/config/scoring";
import type { Restaurant } from "./models";
import type { ScoredRestaurant } from "./scoring";

/**
 * gacha/roulette用の抽選ロジック (docs/specs/decide-flow.md #モード1 #モード3)。
 * I/Oを持たない純関数。乱数源はrngとして注入しテスト容易にする。
 */

/** スコアを重みにした加重ランダム抽選。スコア合計が0以下なら等確率にフォールバック。 */
export function weightedRandomPick(
  scored: ScoredRestaurant[],
  rng: () => number = Math.random,
): ScoredRestaurant {
  if (scored.length === 0) {
    throw new Error("scored candidates must not be empty");
  }
  const total = scored.reduce((sum, item) => sum + Math.max(item.score, 0), 0);
  if (total <= 0) {
    return scored[Math.floor(rng() * scored.length)];
  }
  let threshold = rng() * total;
  for (const item of scored) {
    threshold -= Math.max(item.score, 0);
    if (threshold <= 0) {
      return item;
    }
  }
  return scored[scored.length - 1];
}

/**
 * 「もう一回」用の再抽選。直前候補の重みを一時的に減衰させ連続同一を避ける
 * (docs/specs/decide-flow.md #モード1)。
 */
export function rerollPick(
  scored: ScoredRestaurant[],
  previousRestaurantId: string,
  rng: () => number = Math.random,
): ScoredRestaurant {
  const decayed = scored.map((item) =>
    item.restaurant.id === previousRestaurantId
      ? { ...item, score: item.score * REROLL_DECAY_FACTOR }
      : item,
  );
  return weightedRandomPick(decayed, rng);
}

/** ガチャ3連用の候補数。最後の1件はユーザーが選ぶ (docs/specs/decide-flow.md #モード1)。 */
export const GACHA_MULTI_PICK_COUNT = 3;

/**
 * スコア重み付きの非復元抽選でcount件(母集合が少なければ全件)を返す。
 * ガチャの「3件から選ぶ」モード用。順序は引いた順。
 */
export function weightedRandomPickMany(
  scored: ScoredRestaurant[],
  count: number,
  rng: () => number = Math.random,
): ScoredRestaurant[] {
  const remaining = [...scored];
  const picks: ScoredRestaurant[] = [];
  while (remaining.length > 0 && picks.length < count) {
    const pick = weightedRandomPick(remaining, rng);
    picks.push(pick);
    remaining.splice(
      remaining.findIndex((item) => item.restaurant.id === pick.restaurant.id),
      1,
    );
  }
  return picks;
}

/** 3連ガチャの「もう一回」。直前に出た候補すべての重みを減衰させて引き直す。 */
export function rerollPickMany(
  scored: ScoredRestaurant[],
  previousRestaurantIds: string[],
  count: number,
  rng: () => number = Math.random,
): ScoredRestaurant[] {
  const previous = new Set(previousRestaurantIds);
  const decayed = scored.map((item) =>
    previous.has(item.restaurant.id)
      ? { ...item, score: item.score * REROLL_DECAY_FACTOR }
      : item,
  );
  return weightedRandomPickMany(decayed, count, rng);
}

/**
 * swipe用の提示キュー構築 (docs/specs/decide-flow.md #モード2)。
 * スコア順に上位limit件（初期順はスコア順/シャッフルが未決のため、v1はスコア順を採用）。
 */
export function buildSwipeQueue(scored: ScoredRestaurant[], limit: number): Restaurant[] {
  return [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.restaurant);
}

/** roulette用の等確率抽選 (docs/specs/decide-flow.md #モード3)。 */
export function uniformPick(restaurants: Restaurant[], rng: () => number = Math.random): Restaurant {
  if (restaurants.length === 0) {
    throw new Error("restaurants must not be empty");
  }
  return restaurants[Math.floor(rng() * restaurants.length)];
}

/** ranking集計の加点配分。上位3件に3/2/1点、以降0点 (docs/specs/decide-flow.md 未決事項、v1暫定)。 */
export function rankingPoints(rank: number): number {
  const points = [3, 2, 1];
  return points[rank] ?? 0;
}

/** rankingで加点対象になる順位数(上位3件)。これを超える選択は集計に影響しない。 */
export const RANKING_PICK_LIMIT = 3;

/**
 * vote/rankingの集計からtally最大の候補IDを返す (docs/specs/decide-flow.md #モード4)。
 * 2件以上返れば同点。決着方法は未決事項のため、v1はルーレット/手動選択へ流す。
 */
export function tallyWinners(tallies: { restaurantId: string; tally: number }[]): string[] {
  if (tallies.length === 0) {
    return [];
  }
  const max = Math.max(...tallies.map((t) => t.tally));
  return tallies.filter((t) => t.tally === max).map((t) => t.restaurantId);
}
