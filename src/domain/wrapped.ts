import {
  buildAnnualReview,
  type AnnualReview,
  type AnnualReviewOptions,
  type AnnualReviewSource,
} from "./annualReview";
import type { DecisionMode } from "./models";

/**
 * 年間振り返りのストーリーズ(nomiico Wrapped)に渡すスナップショットを組み立てる純粋関数
 * (docs/specs/annual-review.md #ストーリーズ、docs/adr/0013-annual-review-dom-components.md)。
 *
 * - 結果はシリアライズ可能な plain object にする(DOM コンポーネントへ props で渡すため)。
 * - 日・週・月・年の区切りは端末のローカル時刻。使ったタイムゾーン名を timeZone に残す。
 * - 実績は「決まったルール × 実データ」だけで判定し、届かないものは出さない。
 */

/** ある年に決め終えた決定セッション 1 件。 */
export interface WrappedDecisionSession {
  id: string;
  mode: DecisionMode;
  /** セッションを始めた日時(UTC ISO8601)。 */
  createdAt: string;
  /** 決めた日時(UTC ISO8601)。 */
  completedAt: string;
}

export interface WrappedSource {
  review: AnnualReviewSource;
  decisionSessions: WrappedDecisionSession[];
}

export interface WrappedAchievementTiers {
  firstVisits: readonly number[];
  longWaitDays: readonly number[];
  weeklyStreak: readonly number[];
  decidedAndWent: readonly number[];
  regular: readonly number[];
}

export interface WrappedOptions extends AnnualReviewOptions {
  now: Date;
  /** 集計に使ったタイムゾーンの IANA 名(端末の設定)。 */
  timeZone: string;
  lightMinVisits: number;
  decidingMaxMs: number;
  streakMinWeeks: number;
  achievementTiers: WrappedAchievementTiers;
}

/** empty: 訪問 0 件 / light: 少ない(短いストーリー) / full: 全セクション。 */
export type WrappedDataLevel = "empty" | "light" | "full";

export interface WrappedDailyVisit {
  /** ローカル日付 "YYYY-MM-DD"。 */
  date: string;
  count: number;
}

export interface WrappedWeeklyStreak {
  weeks: number;
  /** 連続の最初の週の月曜日(ローカル日付 "YYYY-MM-DD")。 */
  startWeek: string;
  /** 連続の最後の週の月曜日。 */
  endWeek: string;
}

export interface WrappedDecisions {
  decidedCount: number;
  /** モード別の決めた回数。多い順(同数はモード名順)。 */
  byMode: { mode: DecisionMode; count: number }[];
  /** 決めるのにかかった時間。測れたセッションが無ければ null。 */
  decidingTime: { totalMs: number; measuredCount: number } | null;
  /** 決定モードで決めて行った訪問の数。 */
  wentFromDecisionCount: number;
}

export type WrappedAchievementId =
  "firstVisits" | "longWait" | "weeklyStreak" | "decidedAndWent" | "regular";

export interface WrappedAchievement {
  id: WrappedAchievementId;
  /** 届いた段階の値(例: 10 店、365 日)。 */
  tier: number;
  /** 実際の値。 */
  value: number;
  /** 店に結びつく実績(longWait / regular)ならその店。 */
  restaurant?: { restaurantId: string; restaurantName: string };
}

export interface WrappedSnapshot {
  year: number;
  timeZone: string;
  /** 組み立てた日時(UTC ISO8601)。 */
  generatedAt: string;
  /** 今年の途中なら、何日時点の集計か(ローカル日付)。過去の年は null。 */
  asOfDate: string | null;
  dataLevel: WrappedDataLevel;
  review: AnnualReview;
  /** 訪問があった日数(ローカル日付で重複なし)。 */
  activeDays: number;
  /** 訪問があった日だけを日付順に(年間カレンダー用)。 */
  dailyVisits: WrappedDailyVisit[];
  /** 1〜12 月の訪問回数(index 0 が 1 月)。 */
  monthlyVisits: number[];
  /** 最長の週連続。streakMinWeeks に届かなければ null。 */
  weeklyStreak: WrappedWeeklyStreak | null;
  decisions: WrappedDecisions;
  achievements: WrappedAchievement[];
}

const DAY_MS = 86_400_000;

/** ローカル日付 "YYYY-MM-DD"。 */
export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** ローカル日付を通し番号の日数にする(夏時間の影響を受けないよう UTC の暦で数える)。 */
function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function dayNumberToKey(day: number): string {
  const date = new Date(day * DAY_MS);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** その日を含む週(月曜始まり)の月曜日の通し番号。 */
function mondayOf(day: number): number {
  // 1970-01-01 は木曜日。月曜=0 になるようずらす。
  const weekday = (day + 3) % 7;
  return day - weekday;
}

/** value が届いた最大の段階。どれにも届かなければ null。 */
function reachedTier(value: number, tiers: readonly number[]): number | null {
  let reached: number | null = null;
  for (const tier of tiers)
    if (value >= tier && (reached === null || tier > reached)) reached = tier;
  return reached;
}

function buildWeeklyStreak(mondays: number[], minWeeks: number): WrappedWeeklyStreak | null {
  const sorted = [...new Set(mondays)].sort((a, b) => a - b);
  let best: { start: number; end: number; weeks: number } | null = null;
  let start = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    if (i === 0 || sorted[i] - sorted[i - 1] !== 7) start = sorted[i];
    const weeks = (sorted[i] - start) / 7 + 1;
    // 同じ長さなら早い方(最初に達成した連続)を残す。
    if (!best || weeks > best.weeks) best = { start, end: sorted[i], weeks };
  }
  if (!best || best.weeks < minWeeks) return null;
  return {
    weeks: best.weeks,
    startWeek: dayNumberToKey(best.start),
    endWeek: dayNumberToKey(best.end),
  };
}

function buildDecisions(source: WrappedSource, options: WrappedOptions): WrappedDecisions {
  const modeCounts = new Map<DecisionMode, number>();
  let totalMs = 0;
  let measuredCount = 0;
  for (const session of source.decisionSessions) {
    modeCounts.set(session.mode, (modeCounts.get(session.mode) ?? 0) + 1);
    const ms = new Date(session.completedAt).getTime() - new Date(session.createdAt).getTime();
    // 時計のずれ(負)や放置(上限超え)は測れなかったものとして合計に入れない。
    if (Number.isFinite(ms) && ms >= 0 && ms <= options.decidingMaxMs) {
      totalMs += ms;
      measuredCount += 1;
    }
  }
  const byMode = [...modeCounts.entries()]
    .map(([mode, count]) => ({ mode, count }))
    .sort((a, b) => b.count - a.count || a.mode.localeCompare(b.mode));
  return {
    decidedCount: source.decisionSessions.length,
    byMode,
    decidingTime: measuredCount > 0 ? { totalMs, measuredCount } : null,
    wentFromDecisionCount: source.review.visits.filter((visit) => !!visit.decisionSessionId).length,
  };
}

function buildAchievements(
  review: AnnualReview,
  streak: WrappedWeeklyStreak | null,
  decisions: WrappedDecisions,
  tiers: WrappedAchievementTiers,
): WrappedAchievement[] {
  const achievements: WrappedAchievement[] = [];
  const push = (
    id: WrappedAchievementId,
    value: number,
    tierList: readonly number[],
    restaurant?: WrappedAchievement["restaurant"],
  ) => {
    const tier = reachedTier(value, tierList);
    if (tier !== null)
      achievements.push({ id, tier, value, ...(restaurant ? { restaurant } : {}) });
  };

  push("firstVisits", review.firstTimeCount, tiers.firstVisits);
  const longest = review.dormantVisited.items[0];
  if (longest) {
    push("longWait", longest.waitedDays, tiers.longWaitDays, {
      restaurantId: longest.restaurantId,
      restaurantName: longest.restaurantName,
    });
  }
  if (streak) push("weeklyStreak", streak.weeks, tiers.weeklyStreak);
  push("decidedAndWent", decisions.wentFromDecisionCount, tiers.decidedAndWent);
  if (review.mostVisited) {
    push("regular", review.mostVisited.count, tiers.regular, {
      restaurantId: review.mostVisited.restaurantId,
      restaurantName: review.mostVisited.restaurantName,
    });
  }
  return achievements;
}

export function buildWrappedSnapshot(
  source: WrappedSource,
  options: WrappedOptions,
): WrappedSnapshot {
  const review = buildAnnualReview(source.review, options);
  const { year } = source.review;

  const perDay = new Map<string, number>();
  const mondays: number[] = [];
  const monthlyVisits = new Array<number>(12).fill(0);
  for (const visit of source.review.visits) {
    const date = new Date(visit.visitedAt);
    const key = localDateKey(date);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
    mondays.push(mondayOf(dayNumber(date)));
    monthlyVisits[date.getMonth()] += 1;
  }
  const dailyVisits = [...perDay.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const weeklyStreak = buildWeeklyStreak(mondays, options.streakMinWeeks);
  const decisions = buildDecisions(source, options);

  const dataLevel: WrappedDataLevel =
    review.visitCount === 0
      ? "empty"
      : review.visitCount < options.lightMinVisits
        ? "light"
        : "full";

  return {
    year,
    timeZone: options.timeZone,
    generatedAt: options.now.toISOString(),
    asOfDate: options.now.getFullYear() === year ? localDateKey(options.now) : null,
    dataLevel,
    review,
    activeDays: dailyVisits.length,
    dailyVisits,
    monthlyVisits,
    weeklyStreak,
    decisions,
    achievements: buildAchievements(review, weeklyStreak, decisions, options.achievementTiers),
  };
}

/** 端末のタイムゾーン名。取れない環境では "UTC" ではなく空文字を返し、表示側で伏せる。 */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    return "";
  }
}
