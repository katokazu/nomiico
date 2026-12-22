import type { Restaurant } from "./models";
import { weightedRandomPick } from "./decisionEngine";
import { scoreCandidates, type ScoredRestaurant } from "./scoring";

/**
 * ホーム「今日の一店」の抽選 (docs/adr/0006-home-as-daily-pick.md,
 * docs/specs/home-and-decision-ux.md #ホーム今日の一店)。
 * I/Oを持たない純関数。ローカル日付キーから決定的な乱数シードを作るため、
 * 母数とスコアが変わらない限り同じ日は同じ一店を返す(=1日1店)。
 * スキップ/決定でlast_suggested_atが更新されると当日の母数から外れ、次の一店へ差し替わる。
 */

export type TodayPickResult =
  | { kind: "picked"; pick: ScoredRestaurant; poolCount: number }
  /** 保存ゼロ(コールドスタート)。最初の保存へ案内する。 */
  | { kind: "empty" }
  /** 当日の母数をスキップし尽くした。決定モードか保存追加へ着地させる。 */
  | { kind: "exhausted"; poolCount: number };

/** UTC ISO8601文字列がnowと同じローカル暦日か(保存はUTC・判定/表示はローカルの規約)。 */
export function isSameLocalDay(iso: string, now: Date): boolean {
  const date = new Date(iso);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/** ローカル暦日のキー(例 "2026-07-02")。日次抽選のシードに使う。 */
export function localDateKey(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** 文字列シードから決定的な乱数列を作る(mulberry32)。 */
export function createSeededRng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 保存済み・未アーカイブの母数から今日の一店を抽選する。
 * 今日すでに提案した店(last_suggested_atが当日)は差し替えで同じ店を出さないよう
 * 当日の母数から外す。プールからは消えないため、翌日以降はf_unseenの減点付きで戻る
 * (docs/specs/home-and-decision-ux.md #機能要件)。
 */
export function pickTodaysOne(
  candidates: Restaurant[],
  now: Date,
  /**
   * 日次固定をどの文脈で持つか(いま選んでいるリストの id、docs/specs/lists.md)。
   * 省略時は「すべて」。リストを切り替えて戻すと、元のリストの今日の一店に戻る。
   */
  contextKey?: string,
): TodayPickResult {
  if (candidates.length === 0) {
    return { kind: "empty" };
  }

  const available = candidates.filter(
    (restaurant) =>
      !restaurant.lastSuggestedAt || !isSameLocalDay(restaurant.lastSuggestedAt, now),
  );
  if (available.length === 0) {
    return { kind: "exhausted", poolCount: candidates.length };
  }

  const scored = scoreCandidates(available, { now });
  const seed = contextKey ? `${localDateKey(now)}:${contextKey}` : localDateKey(now);
  const rng = createSeededRng(seed);
  return { kind: "picked", pick: weightedRandomPick(scored, rng), poolCount: candidates.length };
}
