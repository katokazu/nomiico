import type { LabelVisitCount } from "./models";

/**
 * 年間振り返りの指標を組み立てる純粋関数 (docs/specs/annual-review.md #機能要件)。
 * Repository が返す「その年の元データ」から、画面とシェア画像に出す値を作る。
 * 年・月の区切りはローカル時刻。
 */

/** その年の訪問 1 件(アーカイブ済みの店は含まない)。 */
export interface AnnualReviewVisit {
  visitId: string;
  restaurantId: string;
  restaurantName: string;
  /** 店を保存した日時(UTC ISO8601)。 */
  restaurantCreatedAt: string;
  visitedAt: string; // UTC ISO8601
  photoUri?: string;
  /** 決定モードで決めて行った訪問なら、そのセッション ID。 */
  decisionSessionId?: string;
}

/** Repository が返す、ある年の振り返りの元データ。 */
export interface AnnualReviewSource {
  year: number;
  visits: AnnualReviewVisit[];
  /** visits に出てくる各店の、全期間で最初の訪問日時。 */
  firstVisitAtByRestaurant: Record<string, string>;
  /** その年に新しく保存した店の数。 */
  newSavedCount: number;
  topGenres: LabelVisitCount[];
  topAreas: LabelVisitCount[];
}

export interface DormantVisitedItem {
  restaurantId: string;
  restaurantName: string;
  /** 保存から最初の訪問までの日数。 */
  waitedDays: number;
}

export interface AnnualReviewPhoto {
  visitId: string;
  restaurantId: string;
  restaurantName: string;
  photoUri: string;
  visitedAt: string;
}

export interface AnnualReview {
  year: number;
  visitCount: number;
  visitedRestaurantCount: number;
  newSavedCount: number;
  firstTimeCount: number;
  dormantVisited: { count: number; items: DormantVisitedItem[] };
  /** 一番通ったお店。2 回以上行った店が無ければ null。 */
  mostVisited: { restaurantId: string; restaurantName: string; count: number } | null;
  /** 一番よく行った月(1〜12)。訪問が無ければ null。 */
  busiestMonth: { month: number; count: number } | null;
  topGenres: LabelVisitCount[];
  topAreas: LabelVisitCount[];
  photos: AnnualReviewPhoto[];
}

export interface AnnualReviewOptions {
  dormantDays: number;
  dormantLimit: number;
  photoLimit: number;
}

const DAY_MS = 86_400_000;

function isInYear(iso: string, year: number): boolean {
  return new Date(iso).getFullYear() === year;
}

export function buildAnnualReview(
  source: AnnualReviewSource,
  options: AnnualReviewOptions,
): AnnualReview {
  const { year, visits } = source;

  // 店ごとの訪問回数と最後に行った日時(同数タイブレーク用)。
  const perRestaurant = new Map<string, { name: string; count: number; lastAt: string }>();
  const perMonth = new Array<number>(12).fill(0);
  for (const visit of visits) {
    const current = perRestaurant.get(visit.restaurantId);
    if (current) {
      current.count += 1;
      if (visit.visitedAt > current.lastAt) current.lastAt = visit.visitedAt;
    } else {
      perRestaurant.set(visit.restaurantId, {
        name: visit.restaurantName,
        count: 1,
        lastAt: visit.visitedAt,
      });
    }
    perMonth[new Date(visit.visitedAt).getMonth()] += 1;
  }

  // はじめて行った店と、そのうち長く眠っていた店。
  const firstTime: DormantVisitedItem[] = [];
  const seen = new Set<string>();
  for (const visit of visits) {
    if (seen.has(visit.restaurantId)) continue;
    seen.add(visit.restaurantId);
    const firstAt = source.firstVisitAtByRestaurant[visit.restaurantId];
    if (!firstAt || !isInYear(firstAt, year)) continue;
    const waited = Math.floor(
      (new Date(firstAt).getTime() - new Date(visit.restaurantCreatedAt).getTime()) / DAY_MS,
    );
    firstTime.push({
      restaurantId: visit.restaurantId,
      restaurantName: visit.restaurantName,
      waitedDays: Math.max(0, waited),
    });
  }
  const dormant = firstTime
    .filter((item) => item.waitedDays >= options.dormantDays)
    .sort((a, b) => b.waitedDays - a.waitedDays || a.restaurantName.localeCompare(b.restaurantName));

  let mostVisited: AnnualReview["mostVisited"] = null;
  let mostLastAt = "";
  for (const [restaurantId, entry] of perRestaurant) {
    if (entry.count < 2) continue;
    if (
      !mostVisited ||
      entry.count > mostVisited.count ||
      (entry.count === mostVisited.count && entry.lastAt > mostLastAt)
    ) {
      mostVisited = { restaurantId, restaurantName: entry.name, count: entry.count };
      mostLastAt = entry.lastAt;
    }
  }

  let busiestMonth: AnnualReview["busiestMonth"] = null;
  perMonth.forEach((count, index) => {
    if (count > 0 && (!busiestMonth || count > busiestMonth.count)) {
      busiestMonth = { month: index + 1, count };
    }
  });

  const photos = visits
    .filter((visit): visit is AnnualReviewVisit & { photoUri: string } => !!visit.photoUri)
    .sort((a, b) =>
      a.visitedAt === b.visitedAt
        ? b.visitId.localeCompare(a.visitId)
        : b.visitedAt.localeCompare(a.visitedAt),
    )
    .slice(0, options.photoLimit)
    .map((visit) => ({
      visitId: visit.visitId,
      restaurantId: visit.restaurantId,
      restaurantName: visit.restaurantName,
      photoUri: visit.photoUri,
      visitedAt: visit.visitedAt,
    }));

  return {
    year,
    visitCount: visits.length,
    visitedRestaurantCount: perRestaurant.size,
    newSavedCount: source.newSavedCount,
    firstTimeCount: firstTime.length,
    dormantVisited: { count: dormant.length, items: dormant.slice(0, options.dormantLimit) },
    mostVisited,
    busiestMonth,
    topGenres: source.topGenres,
    topAreas: source.topAreas,
    photos,
  };
}

/**
 * 既定で開く年。今年を基本にし、1 月中で前年にデータがあれば前年にする
 * (年明けに去年を振り返る使い方のため)。years は選べる年の一覧。
 */
export function defaultReviewYear(years: number[], now: Date): number {
  const thisYear = now.getFullYear();
  if (now.getMonth() === 0 && years.includes(thisYear - 1)) return thisYear - 1;
  return thisYear;
}

/** 最初の保存・訪問があった年から今年までを新しい順に。データが無ければ今年だけ。 */
export function reviewYearsSince(earliestIso: string | null, now: Date): number[] {
  const thisYear = now.getFullYear();
  const from = earliestIso ? Math.min(new Date(earliestIso).getFullYear(), thisYear) : thisYear;
  const years: number[] = [];
  for (let year = thisYear; year >= from; year -= 1) years.push(year);
  return years;
}
