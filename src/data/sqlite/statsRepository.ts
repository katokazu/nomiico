import { and, asc, desc, eq, gte, inArray, isNotNull, lt, min, sql } from "drizzle-orm";

import type { StatsRepository } from "@/data/repository";
import { reviewYearsSince, type AnnualReviewSource } from "@/domain/annualReview";
import type { WrappedDecisionSession } from "@/domain/wrapped";
import type {
  LabelVisitCount,
  MemoryHighlight,
  MonthlyVisitCount,
  Restaurant,
  StatsSummary,
} from "@/domain/models";

import type { db as Database } from "./client";
import { toRestaurantsWithTags } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import {
  areas,
  decisionSessions,
  genres,
  restaurantAreas,
  restaurantGenres,
  restaurants,
  visits,
} from "./schema";
import { resolveImagePath } from "./imagePath";

/**
 * 振り返り・統計ダッシュボードの集計 (docs/specs/stats-dashboard.md #データ要件)。
 *
 * 新規テーブルは持たず、restaurants / visits / restaurant_genres / restaurant_areas の
 * 読み取り集計だけで完結する。母集合はいずれもアーカイブ済みを除外する。
 */
export class SqliteStatsRepository implements StatsRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async getSummary(): Promise<StatsSummary> {
    const ownerId = await this.ownerId();

    const [restaurantCounts] = await this.db
      .select({
        saved: sql<number>`count(*)`,
        visited: sql<number>`sum(case when ${restaurants.visited} = 1 then 1 else 0 end)`,
        hallOfFame: sql<number>`sum(case when ${restaurants.hallOfFame} = 1 then 1 else 0 end)`,
      })
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), eq(restaurants.archived, 0)));

    // 訪問回数はアーカイブ済み店舗の記録を除くため restaurants と結合して数える。
    const [visitCount] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(and(eq(visits.ownerId, ownerId), eq(restaurants.archived, 0)));

    const savedCount = Number(restaurantCounts?.saved ?? 0);
    const visitedRestaurantCount = Number(restaurantCounts?.visited ?? 0);

    return {
      savedCount,
      visitedRestaurantCount,
      unvisitedCount: savedCount - visitedRestaurantCount,
      totalVisitCount: Number(visitCount?.c ?? 0),
      hallOfFameCount: Number(restaurantCounts?.hallOfFame ?? 0),
    };
  }

  async listDormantWants(limit: number): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(
        and(
          eq(restaurants.ownerId, ownerId),
          eq(restaurants.archived, 0),
          eq(restaurants.visited, 0),
        ),
      )
      // 保存が古い順 = 一番長く眠っている行きたいから先に浮上させる。
      .orderBy(asc(restaurants.createdAt))
      .limit(limit);
    return toRestaurantsWithTags(this.db, rows);
  }

  async listMonthlyVisits(months: number): Promise<MonthlyVisitCount[]> {
    const ownerId = await this.ownerId();
    const now = new Date();
    const buckets = buildMonthBuckets(now, months);
    // 集計はローカル時刻の月で区切る(記録タブの月見出しと同じ)。SQL側の絞り込みは
    // 最古バケットの開始時刻をUTCへ直したものを使い、対象行だけを取り出す。
    const since = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1).toISOString();

    const rows = await this.db
      .select({ visitedAt: visits.visitedAt })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(
        and(
          eq(visits.ownerId, ownerId),
          eq(restaurants.archived, 0),
          gte(visits.visitedAt, since),
        ),
      );

    const counts = new Map(buckets.map((month) => [month, 0]));
    for (const row of rows) {
      const key = localMonthKey(row.visitedAt);
      const current = counts.get(key);
      // 未来日の記録などバケット外の行は捨てる(棒グラフの軸を直近Nか月に保つ)。
      if (current !== undefined) {
        counts.set(key, current + 1);
      }
    }
    return buckets.map((month) => ({ month, count: counts.get(month) ?? 0 }));
  }

  async listTopGenres(limit: number): Promise<LabelVisitCount[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({
        id: genres.id,
        name: genres.name,
        icon: genres.icon,
        color: genres.color,
        count: sql<number>`count(*)`,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .innerJoin(restaurantGenres, eq(restaurantGenres.restaurantId, restaurants.id))
      .innerJoin(genres, eq(restaurantGenres.genreId, genres.id))
      .where(and(eq(visits.ownerId, ownerId), eq(restaurants.archived, 0)))
      .groupBy(genres.id)
      .orderBy(desc(sql`count(*)`), asc(genres.name))
      .limit(limit);
    return rows.map(toLabelVisitCount);
  }

  async listTopAreas(limit: number): Promise<LabelVisitCount[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({
        id: areas.id,
        name: areas.name,
        icon: areas.icon,
        color: areas.color,
        count: sql<number>`count(*)`,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .innerJoin(restaurantAreas, eq(restaurantAreas.restaurantId, restaurants.id))
      .innerJoin(areas, eq(restaurantAreas.areaId, areas.id))
      .where(and(eq(visits.ownerId, ownerId), eq(restaurants.archived, 0)))
      .groupBy(areas.id)
      .orderBy(desc(sql`count(*)`), asc(areas.name))
      .limit(limit);
    return rows.map(toLabelVisitCount);
  }

  async listMemoryHighlights(limit: number): Promise<MemoryHighlight[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({
        visitId: visits.id,
        restaurantId: restaurants.id,
        restaurantName: restaurants.name,
        photoUri: visits.photoUri,
        visitedAt: visits.visitedAt,
        hallOfFame: restaurants.hallOfFame,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(
        and(
          eq(visits.ownerId, ownerId),
          eq(restaurants.archived, 0),
          isNotNull(visits.photoUri),
        ),
      )
      // 同日の記録はvisited_atが同値になるため、idでタイブレークして
      // 上位limit件に入る顔ぶれが呼び出しごとに変わらないようにする。
      .orderBy(desc(visits.visitedAt), desc(visits.id))
      .limit(limit);

    return rows
      // NOT NULL では空文字を弾けないため、実際にURIがある行だけ残す。
      .filter((row): row is typeof row & { photoUri: string } => !!row.photoUri)
      .map((row) => ({
        visitId: row.visitId,
        restaurantId: row.restaurantId,
        restaurantName: row.restaurantName,
        photoUri: resolveImagePath(row.photoUri) ?? row.photoUri,
        visitedAt: row.visitedAt,
        hallOfFame: row.hallOfFame === 1,
      }));
  }
  async listReviewYears(): Promise<number[]> {
    const ownerId = await this.ownerId();
    const [saved] = await this.db
      .select({ earliest: min(restaurants.createdAt) })
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), eq(restaurants.archived, 0)));
    const [visited] = await this.db
      .select({ earliest: min(visits.visitedAt) })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(and(eq(visits.ownerId, ownerId), eq(restaurants.archived, 0)));
    const candidates = [saved?.earliest, visited?.earliest].filter(
      (value): value is string => !!value,
    );
    const earliest = candidates.length > 0 ? candidates.sort()[0] : null;
    return reviewYearsSince(earliest, new Date());
  }

  async getAnnualReviewSource(year: number, topLabelsLimit: number): Promise<AnnualReviewSource> {
    const ownerId = await this.ownerId();
    // 年の区切りはローカル時刻。境界をUTCのISO文字列に直して比較する(月別集計と同じ方式)。
    const start = new Date(year, 0, 1).toISOString();
    const end = new Date(year + 1, 0, 1).toISOString();
    const inYear = and(
      eq(visits.ownerId, ownerId),
      eq(restaurants.archived, 0),
      gte(visits.visitedAt, start),
      lt(visits.visitedAt, end),
    );

    const visitRows = await this.db
      .select({
        visitId: visits.id,
        restaurantId: restaurants.id,
        restaurantName: restaurants.name,
        restaurantCreatedAt: restaurants.createdAt,
        visitedAt: visits.visitedAt,
        photoUri: visits.photoUri,
        decisionSessionId: visits.decisionSessionId,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(inYear);

    const restaurantIds = [...new Set(visitRows.map((row) => row.restaurantId))];
    const firstVisitRows =
      restaurantIds.length === 0
        ? []
        : await this.db
            .select({ restaurantId: visits.restaurantId, firstAt: min(visits.visitedAt) })
            .from(visits)
            .where(and(eq(visits.ownerId, ownerId), inArray(visits.restaurantId, restaurantIds)))
            .groupBy(visits.restaurantId);
    const firstVisitAtByRestaurant: Record<string, string> = {};
    for (const row of firstVisitRows) {
      if (row.firstAt) firstVisitAtByRestaurant[row.restaurantId] = row.firstAt;
    }

    const [saved] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(restaurants)
      .where(
        and(
          eq(restaurants.ownerId, ownerId),
          eq(restaurants.archived, 0),
          gte(restaurants.createdAt, start),
          lt(restaurants.createdAt, end),
        ),
      );

    const topGenres = await this.db
      .select({
        id: genres.id,
        name: genres.name,
        icon: genres.icon,
        color: genres.color,
        count: sql<number>`count(*)`,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .innerJoin(restaurantGenres, eq(restaurantGenres.restaurantId, restaurants.id))
      .innerJoin(genres, eq(restaurantGenres.genreId, genres.id))
      .where(inYear)
      .groupBy(genres.id)
      .orderBy(desc(sql`count(*)`), asc(genres.name))
      .limit(topLabelsLimit);

    const topAreas = await this.db
      .select({
        id: areas.id,
        name: areas.name,
        icon: areas.icon,
        color: areas.color,
        count: sql<number>`count(*)`,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .innerJoin(restaurantAreas, eq(restaurantAreas.restaurantId, restaurants.id))
      .innerJoin(areas, eq(restaurantAreas.areaId, areas.id))
      .where(inYear)
      .groupBy(areas.id)
      .orderBy(desc(sql`count(*)`), asc(areas.name))
      .limit(topLabelsLimit);

    return {
      year,
      visits: visitRows.map((row) => ({
        visitId: row.visitId,
        restaurantId: row.restaurantId,
        restaurantName: row.restaurantName,
        restaurantCreatedAt: row.restaurantCreatedAt,
        visitedAt: row.visitedAt,
        // 空文字は写真なしとして扱う(思い出ハイライトと同じ)。
        photoUri: row.photoUri ? (resolveImagePath(row.photoUri) ?? row.photoUri) : undefined,
        decisionSessionId: row.decisionSessionId ?? undefined,
      })),
      firstVisitAtByRestaurant,
      newSavedCount: Number(saved?.c ?? 0),
      topGenres: topGenres.map(toLabelVisitCount),
      topAreas: topAreas.map(toLabelVisitCount),
    };
  }

  async listAnnualDecisionSessions(year: number): Promise<WrappedDecisionSession[]> {
    const ownerId = await this.ownerId();
    // 年の区切りはローカル時刻(getAnnualReviewSource と同じ)。決めた日時(completed_at)で年に振り分ける。
    const start = new Date(year, 0, 1).toISOString();
    const end = new Date(year + 1, 0, 1).toISOString();
    const rows = await this.db
      .select({
        id: decisionSessions.id,
        mode: decisionSessions.mode,
        createdAt: decisionSessions.createdAt,
        completedAt: decisionSessions.completedAt,
      })
      .from(decisionSessions)
      // 決めた店がアーカイブ済みのセッションは、他の年間指標と同じく母集合から外す。
      .innerJoin(restaurants, eq(decisionSessions.decidedRestaurantId, restaurants.id))
      .where(
        and(
          eq(decisionSessions.ownerId, ownerId),
          eq(decisionSessions.status, "completed"),
          eq(restaurants.archived, 0),
          isNotNull(decisionSessions.completedAt),
          gte(decisionSessions.completedAt, start),
          lt(decisionSessions.completedAt, end),
        ),
      )
      .orderBy(asc(decisionSessions.completedAt));
    return rows.map((row) => ({
      id: row.id,
      mode: row.mode as WrappedDecisionSession["mode"],
      createdAt: row.createdAt,
      completedAt: row.completedAt as string,
    }));
  }
}

function toLabelVisitCount(row: {
  id: string;
  name: string;
  icon: string | null;
  color: string | null;
  count: number;
}): LabelVisitCount {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    count: Number(row.count),
  };
}

/** ローカル時刻での月キー("YYYY-MM")。記録タブの月見出しと同じ区切りにする。 */
function localMonthKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** nowを含む直近monthsか月ぶんの月キーを、古い順に返す。 */
function buildMonthBuckets(now: Date, months: number): string[] {
  const keys: string[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    keys.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}
