import { SqliteRestaurantRepository } from "./restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import { SqliteVisitRepository } from "./visitRepository";
import type { db as Database } from "./client";
import { SqliteDecisionRepository } from "./decisionRepository";

describe("SqliteVisitRepository", () => {
  async function makeRepos() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    return {
      restaurants: new SqliteRestaurantRepository(db, owner),
      decisions: new SqliteDecisionRepository(db, new SqliteRestaurantRepository(db, owner), owner),
      visits: new SqliteVisitRepository(db, owner),
    };
  }

  it("marks a restaurant visited and updates visit_count/last_visited_at", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "初訪問の店", sourceType: "manual" });
    expect(restaurant.visited).toBe(false);

    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-10T12:00:00.000Z" });
    const afterFirst = await restaurants.findById(restaurant.id);
    expect(afterFirst?.visited).toBe(true);
    expect(afterFirst?.visitCount).toBe(1);
    expect(afterFirst?.lastVisitedAt).toBe("2026-01-10T12:00:00.000Z");

    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-02-01T12:00:00.000Z" });
    const afterSecond = await restaurants.findById(restaurant.id);
    expect(afterSecond?.visitCount).toBe(2);
    expect(afterSecond?.lastVisitedAt).toBe("2026-02-01T12:00:00.000Z");
  });

  it("adds a visit with only a rating and edits it later", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "星だけ記録", sourceType: "manual" });

    const visit = await visits.addVisit({ restaurantId: restaurant.id, rating: 4 });
    expect(visit.memo).toBeUndefined();

    const updated = await visits.updateVisit(visit.id, { memo: "美味しかった", revisit: "yes" });
    expect(updated.memo).toBe("美味しかった");
    expect(updated.revisit).toBe("yes");
  });

  it("lists visits for a restaurant", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "複数訪問の店", sourceType: "manual" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-01T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-05T00:00:00.000Z" });

    const list = await visits.listByRestaurant(restaurant.id);
    expect(list).toHaveLength(2);
  });

  it("lists recent visits across restaurants", async () => {
    const { restaurants, visits } = await makeRepos();
    const first = await restaurants.create({ name: "古い記録", sourceType: "manual" });
    const second = await restaurants.create({ name: "新しい記録", sourceType: "manual" });
    await visits.addVisit({ restaurantId: first.id, visitedAt: "2026-01-01T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: second.id, visitedAt: "2026-01-05T00:00:00.000Z" });

    const list = await visits.listRecent();
    expect(list.map((visit) => visit.restaurantId)).toEqual([second.id, first.id]);
  });

  it("pages through recent visits with limit/offset without gaps or repeats", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "たくさん行く店", sourceType: "manual" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-01T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-05T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-09T00:00:00.000Z" });

    // 記録タブの「もっと見る」はこの繋ぎ方でページを継ぎ足す。
    const first = await visits.listRecent({ limit: 2 });
    const second = await visits.listRecent({ limit: 2, offset: 2 });
    expect(first.map((visit) => visit.visitedAt)).toEqual([
      "2026-01-09T00:00:00.000Z",
      "2026-01-05T00:00:00.000Z",
    ]);
    expect(second.map((visit) => visit.visitedAt)).toEqual(["2026-01-01T00:00:00.000Z"]);
    // 満たないページ = 終端。取りこぼしも重複もない。
    expect(second.length).toBeLessThan(2);
  });

  it("pages without duplicates or gaps when many visits share the same date", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "同日連食の店", sourceType: "manual" });
    // 行った日はカレンダー選択(日付のみ)なので、同じ日の記録はvisited_atが同値になる。
    // 同値の並びが不定だとページ境界で重複/欠落が出るため、id でタイブレークしている。
    const sameDay = "2026-02-01T03:00:00.000Z";
    for (let i = 0; i < 10; i += 1) {
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: sameDay });
    }

    const collected: string[] = [];
    for (let offset = 0; offset < 12; offset += 4) {
      const page = await visits.listRecent({ limit: 4, offset });
      collected.push(...page.map((visit) => visit.id));
    }

    expect(collected).toHaveLength(10);
    expect(new Set(collected).size).toBe(10);
    const all = await visits.listRecent();
    expect(collected.sort()).toEqual(all.map((visit) => visit.id).sort());
  });

  it("reports the end of the timeline without an extra empty page", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "ちょうど割り切れる店", sourceType: "manual" });
    // 総数がページサイズの倍数(2ページ×3件)。件数==limitで終端を判定すると、
    // 最終ページでもhasMoreが立ち「もっと見る」が空振りする。
    for (let i = 0; i < 6; i += 1) {
      await visits.addVisit({
        restaurantId: restaurant.id,
        visitedAt: `2026-01-0${i + 1}T03:00:00.000Z`,
      });
    }

    const first = await visits.listRecentPage({ limit: 3, offset: 0 });
    expect(first.visits).toHaveLength(3);
    expect(first.hasMore).toBe(true);

    const second = await visits.listRecentPage({ limit: 3, offset: 3 });
    expect(second.visits).toHaveLength(3);
    // ここで終端。空ページを1回引かせない。
    expect(second.hasMore).toBe(false);
  });

  it("pages with lookahead without dropping or repeating records", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "端数の出る店", sourceType: "manual" });
    const sameDay = "2026-02-01T03:00:00.000Z";
    for (let i = 0; i < 7; i += 1) {
      await visits.addVisit({ restaurantId: restaurant.id, visitedAt: sameDay });
    }

    // 記録タブの「もっと見る」と同じ繋ぎ方。先読みした1件をoffsetに数えると記録が飛ぶ。
    const collected: string[] = [];
    let offset = 0;
    let hasMore = true;
    let pages = 0;
    while (hasMore) {
      const page = await visits.listRecentPage({ limit: 3, offset });
      collected.push(...page.visits.map((visit) => visit.id));
      offset += page.visits.length;
      hasMore = page.hasMore;
      pages += 1;
    }

    expect(pages).toBe(3);
    expect(collected).toHaveLength(7);
    expect(new Set(collected).size).toBe(7);
    const all = await visits.listRecent();
    expect(collected).toEqual(all.map((visit) => visit.id));
  });

  it("orders recent visits by direction on the DB side (paging safe)", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "並び順の店", sourceType: "manual" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-01T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-05T00:00:00.000Z" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-09T00:00:00.000Z" });

    // 古い順の1ページ目は最古から。JS反転だとページ内でしか並ばず通し順が壊れる。
    const oldestFirst = await visits.listRecent({ limit: 2, direction: "asc" });
    expect(oldestFirst.map((visit) => visit.visitedAt)).toEqual([
      "2026-01-01T00:00:00.000Z",
      "2026-01-05T00:00:00.000Z",
    ]);
    expect(await visits.listRecent()).toHaveLength(3);
  });

  it("recomputes restaurants.last_visited_at when a visit date is edited", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "日付を直す店", sourceType: "manual" });
    const visit = await visits.addVisit({
      restaurantId: restaurant.id,
      visitedAt: "2026-01-01T03:00:00.000Z",
    });

    await visits.updateVisit(visit.id, { visitedAt: "2026-03-15T03:00:00.000Z" });
    // 最終訪問日は探すタブのソートやスコアリングが読むので、日付の編集にも追随する必要がある。
    expect((await restaurants.findById(restaurant.id))?.lastVisitedAt).toBe(
      "2026-03-15T03:00:00.000Z",
    );

    // 過去方向へ戻したときは、残る記録のうち最新の日付まで下がる。
    await visits.addVisit({
      restaurantId: restaurant.id,
      visitedAt: "2026-02-01T03:00:00.000Z",
    });
    await visits.updateVisit(visit.id, { visitedAt: "2026-01-01T03:00:00.000Z" });
    expect((await restaurants.findById(restaurant.id))?.lastVisitedAt).toBe(
      "2026-02-01T03:00:00.000Z",
    );
  });

  it("deletes a visit and recomputes restaurant visit aggregates", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "記録を消す店", sourceType: "manual" });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-01T00:00:00.000Z" });
    const newer = await visits.addVisit({
      restaurantId: restaurant.id,
      visitedAt: "2026-02-01T00:00:00.000Z",
    });

    await visits.deleteVisit(newer.id);
    const afterFirstDelete = await restaurants.findById(restaurant.id);
    expect(afterFirstDelete?.visited).toBe(true);
    expect(afterFirstDelete?.visitCount).toBe(1);
    expect(afterFirstDelete?.lastVisitedAt).toBe("2026-01-01T00:00:00.000Z");

    const [remaining] = await visits.listByRestaurant(restaurant.id);
    await visits.deleteVisit(remaining.id);
    const afterAllDeleted = await restaurants.findById(restaurant.id);
    expect(afterAllDeleted?.visited).toBe(false);
    expect(afterAllDeleted?.visitCount).toBe(0);
    expect(afterAllDeleted?.lastVisitedAt).toBeUndefined();
    await expect(visits.findById(newer.id)).resolves.toBeNull();
  });

  it("finds a completed decision session that has not been recorded", async () => {
    const { restaurants, decisions, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "記録待ちの店", sourceType: "manual" });
    const session = await decisions.startSession("gacha", {});
    await decisions.complete(session.id, restaurant.id);

    const pending = await visits.findPendingRecordPrompt();
    expect(pending?.id).toBe(session.id);

    await visits.addVisit({ restaurantId: restaurant.id, decisionSessionId: session.id, rating: 5 });
    await expect(visits.findPendingRecordPrompt()).resolves.toBeNull();
  });

  it("「行った！」は決定した日で1件だけ記録し、取り消すと元の集計に戻る (V10)", async () => {
    const { restaurants, decisions, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "決めた店", sourceType: "manual" });
    const session = await decisions.startSession("gacha", {});
    await decisions.complete(session.id, restaurant.id);
    const completedAt = new Date((await decisions.getSession(session.id)).completedAt!);

    const first = await visits.recordDecidedVisit(session.id);
    const second = await visits.recordDecidedVisit(session.id);
    expect(first.created).toBe(true);
    expect(second).toEqual({ visit: first.visit, created: false });
    expect(new Date(first.visit.visitedAt).toDateString()).toBe(completedAt.toDateString());
    expect((await restaurants.findById(restaurant.id))?.visitCount).toBe(1);
    expect(await visits.findPendingRecordPrompt()).toBeNull();

    await visits.deleteVisit(first.visit.id);
    const restored = await restaurants.findById(restaurant.id);
    expect(restored).toMatchObject({ visited: false, visitCount: 0 });
    expect(restored?.lastVisitedAt).toBeUndefined();
    expect((await visits.findPendingRecordPrompt())?.id).toBe(session.id);
  });

  it("店名・メモ・同行者から、かなや全角の違いを吸収して探す (V7)", async () => {
    const { restaurants, visits } = await makeRepos();
    const bird = await restaurants.create({ name: "トリ吉", sourceType: "manual" });
    const other = await restaurants.create({ name: "別の店", sourceType: "manual" });
    const byName = await visits.addVisit({
      restaurantId: bird.id,
      visitedAt: "2026-01-01T03:00:00.000Z",
    });
    const byMemo = await visits.addVisit({
      restaurantId: other.id,
      visitedAt: "2026-01-03T03:00:00.000Z",
      memo: "とり吉より好き",
    });
    const byCompanion = await visits.addVisit({
      restaurantId: other.id,
      visitedAt: "2026-01-02T03:00:00.000Z",
      companion: "ﾀﾅｶさん",
    });

    expect((await visits.searchVisits("とり 吉")).map((visit) => visit.id)).toEqual([
      byMemo.id,
      byName.id,
    ]);
    expect((await visits.searchVisits("たなか")).map((visit) => visit.id)).toEqual([
      byCompanion.id,
    ]);
    expect(await visits.searchVisits("  ")).toEqual([]);
  });

  it("期間の始まりを含み、終わりを含まない (V8)", async () => {
    const { restaurants, visits } = await makeRepos();
    const restaurant = await restaurants.create({ name: "店", sourceType: "manual" });
    const start = await visits.addVisit({
      restaurantId: restaurant.id,
      visitedAt: "2026-01-01T00:00:00.000Z",
    });
    await visits.addVisit({ restaurantId: restaurant.id, visitedAt: "2026-01-02T00:00:00.000Z" });

    const found = await visits.listBetween("2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z");
    expect(found.map((visit) => visit.id)).toEqual([start.id]);
  });
});

describe("undoRecordedVisit (V10)", () => {
  it("CSV から復元した履歴のない回数・最終日・訪問済みを、記録前に戻す", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    const restaurants = new SqliteRestaurantRepository(db, owner);
    const visits = new SqliteVisitRepository(db, owner);
    const saved = await restaurants.create({ name: "とり吉", sourceType: "manual" });
    const before = await restaurants.update(saved.id, {
      visited: true,
      visitCount: 4,
      lastVisitedAt: "2024-01-01T03:00:00.000Z",
    });
    const visit = await visits.addVisit({ restaurantId: saved.id });
    await visits.undoRecordedVisit(visit.id, before);
    expect(await visits.findById(visit.id)).toBeNull();
    expect(await restaurants.findById(saved.id)).toMatchObject({
      visited: true,
      visitCount: 4,
      lastVisitedAt: "2024-01-01T03:00:00.000Z",
    });
  });
});
