import { SqliteAreaRepository } from "./areaRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteStatsRepository } from "./statsRepository";
import { SqliteDecisionRepository } from "./decisionRepository";
import { decisionSessions as sessionsTable, restaurants as restaurantsTable } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import { eq } from "drizzle-orm";
import { SqliteVisitRepository } from "./visitRepository";
import type { db as Database } from "./client";

/**
 * 振り返り・統計ダッシュボードの集計 (docs/specs/stats-dashboard.md #データ要件)。
 * アーカイブ除外・空データの扱い・月バケットの連続性を検証する。
 */
describe("SqliteStatsRepository", () => {
  async function makeRepos() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    const restaurantRepo = new SqliteRestaurantRepository(db, owner);
    return {
      db,
      restaurants: restaurantRepo,
      decisions: new SqliteDecisionRepository(db, restaurantRepo, owner),
      visits: new SqliteVisitRepository(db, owner),
      genres: new SqliteGenreRepository(db, owner),
      areas: new SqliteAreaRepository(db, owner),
      stats: new SqliteStatsRepository(db, owner),
    };
  }

  /** 当月からoffsetか月前の15日(ローカル時刻)。月バケットの境界を跨がない安全な日付。 */
  function monthsAgo(offset: number): string {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() - offset, 15, 12).toISOString();
  }

  function monthKey(offset: number): string {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  describe("getSummary", () => {
    it("returns zeroes for an empty owner", async () => {
      const { stats } = await makeRepos();
      expect(await stats.getSummary()).toEqual({
        savedCount: 0,
        visitedRestaurantCount: 0,
        unvisitedCount: 0,
        totalVisitCount: 0,
        hallOfFameCount: 0,
      });
    });

    it("counts saved/visited/hall-of-fame and total visits", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const visited = await restaurants.create({ name: "行った店", sourceType: "manual" });
      const hof = await restaurants.create({ name: "殿堂の店", sourceType: "manual" });
      await restaurants.create({ name: "まだの店", sourceType: "manual" });

      await restaurants.update(hof.id, { hallOfFame: true });
      // 同じ店への再訪は店舗数1・訪問回数2として数える。
      await visits.addVisit({ restaurantId: visited.id });
      await visits.addVisit({ restaurantId: visited.id });
      await visits.addVisit({ restaurantId: hof.id });

      expect(await stats.getSummary()).toEqual({
        savedCount: 3,
        visitedRestaurantCount: 2,
        unvisitedCount: 1,
        totalVisitCount: 3,
        hallOfFameCount: 1,
      });
    });

    it("excludes archived restaurants and their visits", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const kept = await restaurants.create({ name: "残す店", sourceType: "manual" });
      const archived = await restaurants.create({ name: "しまった店", sourceType: "manual" });
      await visits.addVisit({ restaurantId: kept.id });
      await visits.addVisit({ restaurantId: archived.id });
      await restaurants.setArchived(archived.id, true);

      const summary = await stats.getSummary();
      expect(summary.savedCount).toBe(1);
      expect(summary.visitedRestaurantCount).toBe(1);
      expect(summary.totalVisitCount).toBe(1);
    });
  });

  describe("listDormantWants", () => {
    it("returns unvisited restaurants oldest first, up to the limit", async () => {
      const { db, restaurants, stats } = await makeRepos();
      const old = await restaurants.create({ name: "古い行きたい", sourceType: "manual" });
      const recent = await restaurants.create({ name: "最近の行きたい", sourceType: "manual" });
      // createdAtは採番時刻が同秒になりうるため、順序の検証用に明示的に離す。
      await db.run(
        `UPDATE restaurants SET created_at = '2024-01-01T00:00:00.000Z' WHERE id = '${old.id}'`,
      );
      await db.run(
        `UPDATE restaurants SET created_at = '2026-01-01T00:00:00.000Z' WHERE id = '${recent.id}'`,
      );

      const dormant = await stats.listDormantWants(5);
      expect(dormant.map((r) => r.name)).toEqual(["古い行きたい", "最近の行きたい"]);

      expect(await stats.listDormantWants(1)).toHaveLength(1);
    });

    it("excludes visited and archived restaurants", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const visited = await restaurants.create({ name: "行った店", sourceType: "manual" });
      const archived = await restaurants.create({ name: "しまった店", sourceType: "manual" });
      await restaurants.create({ name: "眠っている店", sourceType: "manual" });
      await visits.addVisit({ restaurantId: visited.id });
      await restaurants.setArchived(archived.id, true);

      const dormant = await stats.listDormantWants(10);
      expect(dormant.map((r) => r.name)).toEqual(["眠っている店"]);
    });
  });

  describe("listMonthlyVisits", () => {
    it("fills every month in the window, including months with no visits", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const restaurant = await restaurants.create({ name: "推移の店", sourceType: "manual" });
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: monthsAgo(0) });
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: monthsAgo(0) });
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: monthsAgo(2) });

      const monthly = await stats.listMonthlyVisits(3);
      expect(monthly).toEqual([
        { month: monthKey(2), count: 1 },
        { month: monthKey(1), count: 0 },
        { month: monthKey(0), count: 2 },
      ]);
    });

    it("drops visits older than the window", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const restaurant = await restaurants.create({ name: "古い記録の店", sourceType: "manual" });
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: monthsAgo(6) });

      const monthly = await stats.listMonthlyVisits(3);
      expect(monthly).toHaveLength(3);
      expect(monthly.every((bucket) => bucket.count === 0)).toBe(true);
    });
  });

  describe("listTopGenres / listTopAreas", () => {
    it("ranks labels by visit count and keeps ties stable by name", async () => {
      const { restaurants, visits, genres, areas, stats } = await makeRepos();
      const ramen = await genres.createGenre("ラーメン");
      const sushi = await genres.createGenre("寿司");
      const shibuya = await areas.createArea("渋谷");

      const a = await restaurants.create({ name: "店A", sourceType: "manual" });
      const b = await restaurants.create({ name: "店B", sourceType: "manual" });
      await genres.setRestaurantGenres(a.id, [ramen.id]);
      await genres.setRestaurantGenres(b.id, [sushi.id]);
      await areas.setRestaurantAreas(a.id, [shibuya.id]);

      // ラーメンは2回、寿司は1回。エリアはAの2訪問ぶんだけ数える。
      await visits.addVisit({ restaurantId: a.id });
      await visits.addVisit({ restaurantId: a.id });
      await visits.addVisit({ restaurantId: b.id });

      expect(await stats.listTopGenres(5)).toEqual([
        expect.objectContaining({ name: "ラーメン", count: 2 }),
        expect.objectContaining({ name: "寿司", count: 1 }),
      ]);
      expect(await stats.listTopAreas(5)).toEqual([
        expect.objectContaining({ name: "渋谷", count: 2 }),
      ]);
    });

    it("counts a restaurant under each of its labels", async () => {
      const { restaurants, visits, genres, stats } = await makeRepos();
      const izakaya = await genres.createGenre("居酒屋");
      const yakitori = await genres.createGenre("焼鳥");
      const restaurant = await restaurants.create({ name: "多ジャンル店", sourceType: "manual" });
      await genres.setRestaurantGenres(restaurant.id, [izakaya.id, yakitori.id]);
      await visits.addVisit({ restaurantId: restaurant.id });

      const top = await stats.listTopGenres(5);
      expect(top).toHaveLength(2);
      expect(top.every((item) => item.count === 1)).toBe(true);
    });

    it("returns nothing when there are no visits", async () => {
      const { restaurants, genres, stats } = await makeRepos();
      const genre = await genres.createGenre("未訪問ジャンル");
      const restaurant = await restaurants.create({ name: "未訪問店", sourceType: "manual" });
      await genres.setRestaurantGenres(restaurant.id, [genre.id]);

      expect(await stats.listTopGenres(5)).toEqual([]);
      expect(await stats.listTopAreas(5)).toEqual([]);
    });
  });

  describe("listMemoryHighlights", () => {
    it("returns photo visits newest first and skips visits without a photo", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const restaurant = await restaurants.create({ name: "写真の店", sourceType: "manual" });
      await visits.addVisit({
        restaurantId: restaurant.id,
        visitedAt: "2026-01-01T00:00:00.000Z",
        photoUri: "file:///old.jpg",
      });
      await visits.addVisit({
        restaurantId: restaurant.id,
        visitedAt: "2026-03-01T00:00:00.000Z",
        photoUri: "file:///new.jpg",
      });
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-04-01T00:00:00.000Z" });

      const highlights = await stats.listMemoryHighlights(10);
      expect(highlights.map((h) => h.photoUri)).toEqual(["file:///new.jpg", "file:///old.jpg"]);
      expect(highlights[0]).toMatchObject({
        restaurantId: restaurant.id,
        restaurantName: "写真の店",
        hallOfFame: false,
      });
    });

    it("caps the result at the given limit and excludes archived restaurants", async () => {
      const { restaurants, visits, stats } = await makeRepos();
      const kept = await restaurants.create({ name: "残す店", sourceType: "manual" });
      const archived = await restaurants.create({ name: "しまった店", sourceType: "manual" });
      await visits.addVisit({ restaurantId: kept.id, photoUri: "file:///a.jpg" });
      await visits.addVisit({ restaurantId: kept.id, photoUri: "file:///b.jpg" });
      await visits.addVisit({ restaurantId: archived.id, photoUri: "file:///c.jpg" });
      await restaurants.setArchived(archived.id, true);

      expect(await stats.listMemoryHighlights(1)).toHaveLength(1);
      const all = await stats.listMemoryHighlights(10);
      expect(all).toHaveLength(2);
      expect(all.every((h) => h.restaurantName === "残す店")).toBe(true);
    });
  });

  describe("annual review", () => {
    /** ローカル時刻の日付を UTC ISO へ(年の境界をローカルで扱う前提に合わせる)。 */
    function local(year: number, month: number, day: number): string {
      return new Date(year, month - 1, day, 12).toISOString();
    }

    it("collects only visits inside the local year and excludes archived restaurants", async () => {
      const { db, restaurants, visits, genres, stats } = await makeRepos();
      const a = await restaurants.create({ name: "A", sourceType: "manual" });
      const archived = await restaurants.create({ name: "しまった店", sourceType: "manual" });
      await db
        .update(restaurantsTable)
        .set({ createdAt: local(2024, 1, 1) })
        .where(eq(restaurantsTable.id, a.id));
      const ramen = await genres.createGenre("ラーメン");
      await genres.setRestaurantGenres(a.id, [ramen.id]);

      await visits.addVisit({ restaurantId: a.id, visitedAt: local(2025, 12, 31) });
      await visits.addVisit({ restaurantId: a.id, visitedAt: local(2026, 1, 1) });
      await visits.addVisit({ restaurantId: a.id, visitedAt: local(2026, 6, 1) });
      await visits.addVisit({ restaurantId: archived.id, visitedAt: local(2026, 6, 1) });
      await restaurants.setArchived(archived.id, true);

      const source = await stats.getAnnualReviewSource(2026, 3);
      expect(source.visits.map((v) => v.visitedAt).sort()).toEqual([
        local(2026, 1, 1),
        local(2026, 6, 1),
      ]);
      // 初訪問は年をまたいだ前年の記録になる。
      expect(source.firstVisitAtByRestaurant[a.id]).toBe(local(2025, 12, 31));
      expect(source.topGenres).toEqual([
        expect.objectContaining({ name: "ラーメン", count: 2 }),
      ]);
    });

    it("counts restaurants newly saved in the year", async () => {
      const { db, restaurants, stats } = await makeRepos();
      const old = await restaurants.create({ name: "去年", sourceType: "manual" });
      await db
        .update(restaurantsTable)
        .set({ createdAt: local(2025, 5, 1) })
        .where(eq(restaurantsTable.id, old.id));
      const fresh = await restaurants.create({ name: "今年", sourceType: "manual" });
      await db
        .update(restaurantsTable)
        .set({ createdAt: local(2026, 5, 1) })
        .where(eq(restaurantsTable.id, fresh.id));

      const source = await stats.getAnnualReviewSource(2026, 3);
      expect(source.newSavedCount).toBe(1);
      expect(source.visits).toEqual([]);
    });

    it("carries the decision session of visits decided in a decision mode", async () => {
      const { restaurants, visits, decisions, stats } = await makeRepos();
      const a = await restaurants.create({ name: "A", sourceType: "manual" });
      const session = await decisions.startSession("gacha", {});
      await visits.addVisit({
        restaurantId: a.id,
        visitedAt: local(2026, 3, 1),
        decisionSessionId: session.id,
      });
      await visits.addVisit({ restaurantId: a.id, visitedAt: local(2026, 3, 2) });
      const source = await stats.getAnnualReviewSource(2026, 3);
      const bySession = source.visits
        .map((v) => [v.visitedAt, v.decisionSessionId] as const)
        .sort(([x], [y]) => x.localeCompare(y));
      expect(bySession).toEqual([
        [local(2026, 3, 1), session.id],
        [local(2026, 3, 2), undefined],
      ]);
    });

    it("lists completed decision sessions of the local year, excluding archived picks", async () => {
      const { db, restaurants, decisions, stats } = await makeRepos();
      const a = await restaurants.create({ name: "A", sourceType: "manual" });
      const archived = await restaurants.create({ name: "しまった店", sourceType: "manual" });

      async function decide(restaurantId: string, createdAt: string, completedAt: string) {
        const session = await decisions.startSession("gacha", {});
        await decisions.complete(session.id, restaurantId);
        await db
          .update(sessionsTable)
          .set({ createdAt, completedAt })
          .where(eq(sessionsTable.id, session.id));
        return session.id;
      }

      const inYear = await decide(a.id, local(2026, 5, 1), local(2026, 5, 1));
      await decide(a.id, local(2025, 12, 31), local(2025, 12, 31));
      await decide(archived.id, local(2026, 6, 1), local(2026, 6, 1));
      await restaurants.setArchived(archived.id, true);
      // 決めずに終わったセッションは含めない。
      const cancelled = await decisions.startSession("swipe", {});
      await decisions.cancel(cancelled.id);

      const sessions = await stats.listAnnualDecisionSessions(2026);
      expect(sessions).toEqual([
        { id: inYear, mode: "gacha", createdAt: local(2026, 5, 1), completedAt: local(2026, 5, 1) },
      ]);
    });

    it("lists years from the earliest save or visit", async () => {
      const { db, restaurants, stats } = await makeRepos();
      const old = await restaurants.create({ name: "古い", sourceType: "manual" });
      await db
        .update(restaurantsTable)
        .set({ createdAt: local(2024, 3, 1) })
        .where(eq(restaurantsTable.id, old.id));

      const years = await stats.listReviewYears();
      const thisYear = new Date().getFullYear();
      expect(years[0]).toBe(thisYear);
      expect(years[years.length - 1]).toBe(2024);
    });
  });
});
