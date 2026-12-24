import { AGE_SATURATION_DAYS, SCORING_WEIGHTS, UNSEEN_SATURATION_DAYS } from "@/config/scoring";
import type { Restaurant } from "./models";

/**
 * 「今行くべき」スコア算出 (docs/specs/scoring.md)。
 * 座標が無いため物理距離は含めない。I/Oを持たない純関数、Repositoryが渡すデータのみで動く
 * (docs/patterns/implementation-patterns.md #ドメインロジックの純粋性)。
 */

export interface ScoringContext {
  now: Date;
  selectedTagIds?: string[];
  currentSeasonTagName?: string;
}

export interface ScoredRestaurant {
  restaurant: Restaurant;
  score: number;
  /** 抽選の方式で変えた重み。無ければ score をそのまま使う (domain/drawMethod.ts)。 */
  weight?: number;
  contributions: Record<keyof typeof SCORING_WEIGHTS, number>;
}

function daysSince(iso: string, now: Date): number {
  const diffMs = now.getTime() - new Date(iso).getTime();
  return Math.max(0, diffMs / (1000 * 60 * 60 * 24));
}

export function fDesire(restaurant: Restaurant): number {
  return (restaurant.desireLevel - 1) / 4;
}

export function fAge(restaurant: Restaurant, now: Date): number {
  return Math.min(daysSince(restaurant.createdAt, now) / AGE_SATURATION_DAYS, 1);
}

export function fUnseen(restaurant: Restaurant, now: Date): number {
  if (!restaurant.lastSuggestedAt) {
    return 1;
  }
  return Math.min(daysSince(restaurant.lastSuggestedAt, now) / UNSEEN_SATURATION_DAYS, 1);
}

/** タグ一致度(Jaccard係数の簡易版) + 季節タグ一致。文脈指定が無ければ中立値0.5。 */
export function fContext(restaurant: Restaurant, context: ScoringContext): number {
  const selected = context.selectedTagIds;
  if (!selected || selected.length === 0) {
    return 0.5;
  }
  const restaurantTagIds = new Set(restaurant.tags.map((tag) => tag.id));
  const overlap = selected.filter((id) => restaurantTagIds.has(id)).length;
  const union = new Set([...selected, ...restaurantTagIds]).size;
  return union === 0 ? 0.5 : overlap / union;
}

export function fNovelty(restaurant: Restaurant): number {
  return restaurant.visited ? 1 / (restaurant.visitCount + 1) : 1;
}

/**
 * 提案理由の生成 (docs/specs/scoring.md #提案理由の生成)。
 * 寄与(重み×f値)の大きい順に上位3件まで、要素→メッセージのマップで自然文へ変換する。
 * しきい値未満の要素は「理由」として弱いため出さない(該当なしなら空配列)。
 */
export function buildSuggestionReasons(scored: ScoredRestaurant, now: Date): string[] {
  const { restaurant, contributions } = scored;
  const texts: Partial<Record<keyof typeof SCORING_WEIGHTS, string>> = {};

  if (contributions.desire >= 0.75) {
    texts.desire = "行きたい度が高い候補です";
  }
  const ageDays = Math.floor(daysSince(restaurant.createdAt, now));
  if (ageDays >= 30) {
    texts.age = `保存してから${ageDays}日経っています`;
  }
  if (!restaurant.lastSuggestedAt) {
    texts.unseen = "まだ提案に出ていない候補です";
  } else if (contributions.unseen >= 0.5) {
    texts.unseen = "しばらく提案に出ていません";
  }
  if (contributions.context > 0.5) {
    texts.context = "選んだ条件に合っています";
  }
  if (!restaurant.visited) {
    texts.novelty = "まだ行っていないお店です";
  }

  return (Object.keys(texts) as (keyof typeof SCORING_WEIGHTS)[])
    .sort(
      (a, b) =>
        SCORING_WEIGHTS[b] * contributions[b] - SCORING_WEIGHTS[a] * contributions[a],
    )
    .slice(0, 3)
    .map((key) => texts[key]!);
}

export function scoreCandidates(
  restaurants: Restaurant[],
  context: ScoringContext,
): ScoredRestaurant[] {
  return restaurants.map((restaurant) => {
    const contributions = {
      desire: fDesire(restaurant),
      age: fAge(restaurant, context.now),
      unseen: fUnseen(restaurant, context.now),
      context: fContext(restaurant, context),
      novelty: fNovelty(restaurant),
    };
    const score =
      100 *
      (SCORING_WEIGHTS.desire * contributions.desire +
        SCORING_WEIGHTS.age * contributions.age +
        SCORING_WEIGHTS.unseen * contributions.unseen +
        SCORING_WEIGHTS.context * contributions.context +
        SCORING_WEIGHTS.novelty * contributions.novelty);
    return { restaurant, score, contributions };
  });
}
