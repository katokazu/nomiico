import type { db as Database } from "./client";
import { createLocalSqliteRepository } from "./localRepository";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import { SqliteTrashRepository } from "./trashRepository";

const owner = async () => TEST_OWNER_ID;

async function setup() {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return { db, repo: createLocalSqliteRepository(db, owner) };
}

describe("ゴミ箱 (SAFE01)", () => {
  it("店を消すと一覧・検索・抽選・統計・記録・閲覧履歴のどこにも出ず、画像は使用中のまま残る", async () => {
    const { repo } = await setup();
    const shop = await repo.restaurants.create({
      name: "とり吉",
      sourceType: "manual",
      thumbnailUrl: "images/a.jpg",
    });
    const tag = await repo.tags.createTag("焼鳥", "custom");
    await repo.tags.setRestaurantTags(shop.id, [tag.id]);
    await repo.visits.addVisit({ restaurantId: shop.id, photoUri: "images/v.jpg" });
    await repo.viewHistory.record(shop.id);
    await repo.pins.setPins(shop.id, [{ pinId: "normal", pinned: true }]);

    await repo.trash.trashRestaurants([shop.id]);

    expect(await repo.restaurants.findById(shop.id)).toBeNull();
    expect(await repo.restaurants.findByIds([shop.id])).toEqual([]);
    expect(await repo.restaurants.findByName("とり吉")).toEqual([]);
    expect(await repo.restaurants.list({ includeArchived: true, includeVisited: true })).toEqual(
      [],
    );
    expect(await repo.restaurants.search({})).toEqual([]);
    expect(await repo.restaurants.listPinned()).toEqual([]);
    expect(await repo.restaurants.countCandidates({})).toBe(0);
    expect(await repo.visits.listRecent()).toEqual([]);
    expect(await repo.visits.searchVisits("とり")).toEqual([]);
    expect(await repo.viewHistory.listRecent()).toEqual([]);
    expect((await repo.stats.getSummary()).totalVisitCount).toBe(0);
    expect(await repo.stats.listMemoryHighlights(5)).toEqual([]);
    expect((await repo.tags.listTagsWithCounts())[0].restaurantCount).toBe(0);
    expect((await repo.images.listAll()).sort()).toEqual(["images/a.jpg", "images/v.jpg"]);
    await expect(repo.visits.addVisit({ restaurantId: shop.id })).rejects.toThrow("not found");
  });

  it("店を戻しても、先に単独で消した記録は戻さない。アーカイブ・ピン・ラベルは元のまま", async () => {
    const { repo } = await setup();
    const shop = await repo.restaurants.create({ name: "餃子食堂", sourceType: "manual" });
    const tag = await repo.tags.createTag("餃子", "custom");
    await repo.tags.setRestaurantTags(shop.id, [tag.id]);
    await repo.pins.setPins(shop.id, [{ pinId: "normal", pinned: true }]);
    const old = await repo.visits.addVisit({
      restaurantId: shop.id,
      visitedAt: "2026-01-01T03:00:00.000Z",
    });
    const recent = await repo.visits.addVisit({
      restaurantId: shop.id,
      visitedAt: "2026-02-01T03:00:00.000Z",
    });
    await repo.restaurants.setArchived(shop.id, true);
    await repo.trash.trashVisits([old.id]);
    const before = await repo.restaurants.findById(shop.id);
    await repo.trash.trashRestaurants([shop.id]);

    const trash = await repo.trash.list();
    expect(trash.restaurants).toHaveLength(1);
    expect(trash.restaurants[0].visitCount).toBe(1);
    expect(trash.visits.map((item) => [item.visit.id, item.restaurantDeleted])).toEqual([
      [old.id, true],
    ]);
    // 店がゴミ箱にある間は、記録だけを戻せない。
    expect(await repo.trash.restoreVisits([old.id])).toBe(0);

    expect(await repo.trash.restoreRestaurants([shop.id])).toBe(1);
    expect(await repo.restaurants.findById(shop.id)).toEqual(before);
    expect((await repo.visits.listByRestaurant(shop.id)).map((visit) => visit.id)).toEqual([
      recent.id,
    ]);
    expect(await repo.trash.restoreVisits([old.id])).toBe(1);
    expect((await repo.restaurants.findById(shop.id))?.visitCount).toBe(2);
  });

  it("記録だけを消して戻すと訪問回数が元に戻り、記録の無い訪問回数も失わない", async () => {
    const { repo } = await setup();
    const shop = await repo.restaurants.create({ name: "常連の店", sourceType: "manual" });
    // 軽量CSVから復元した店: 回数だけがあり、記録は無い。
    await repo.restaurants.update(shop.id, {
      visited: true,
      visitCount: 5,
      lastVisitedAt: "2025-12-01T03:00:00.000Z",
    });
    const visit = await repo.visits.addVisit({
      restaurantId: shop.id,
      visitedAt: "2026-02-01T03:00:00.000Z",
    });
    const deletionId = await repo.trash.trashVisits([visit.id]);
    expect(await repo.restaurants.findById(shop.id)).toMatchObject({
      visited: true,
      visitCount: 5,
    });
    expect(await repo.trash.restoreDeletion(deletionId)).toBe(1);
    expect(await repo.restaurants.findById(shop.id)).toMatchObject({
      visitCount: 6,
      lastVisitedAt: "2026-02-01T03:00:00.000Z",
    });
  });

  it("まとめて消した店を1回で取り消せて、二重に取り消しても変わらない", async () => {
    const { repo } = await setup();
    const a = await repo.restaurants.create({ name: "A", sourceType: "manual" });
    const b = await repo.restaurants.create({ name: "B", sourceType: "manual" });
    await repo.visits.addVisit({ restaurantId: a.id });
    const deletionId = await repo.trash.trashRestaurants([a.id, b.id]);
    expect(await repo.trash.restoreDeletion(deletionId)).toBe(2);
    expect(await repo.trash.restoreDeletion(deletionId)).toBe(0);
    expect(await repo.visits.listRecent()).toHaveLength(1);
  });

  it("期限の直前は残し、期限ちょうどから消す。決定の履歴には店の情報を残さない", async () => {
    const { db, repo } = await setup();
    const shop = await repo.restaurants.create({ name: "期限の店", sourceType: "manual" });
    const session = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(session.id, shop.id);
    const at = new Date(2026, 0, 1, 12);
    let now = at;
    const trash = new SqliteTrashRepository(db, owner, () => now);
    await trash.trashRestaurants([shop.id]);
    expect(await repo.visits.findPendingRecordPrompt()).toBeNull();

    now = new Date(2026, 0, 31, 11, 59, 59);
    expect(await trash.purgeExpired()).toEqual({ restaurants: 0, visits: 0 });
    now = new Date(2026, 0, 31, 12);
    expect(await trash.purgeExpired()).toEqual({ restaurants: 1, visits: 0 });
    expect(await trash.list()).toEqual({ restaurants: [], visits: [] });
    expect((await repo.decisions.getSession(session.id)).decidedRestaurantId).toBeUndefined();
  });

  it("完全削除はゴミ箱に無い店・記録に触れない", async () => {
    const { repo } = await setup();
    const shop = await repo.restaurants.create({ name: "残す店", sourceType: "manual" });
    const visit = await repo.visits.addVisit({ restaurantId: shop.id });
    expect(await repo.trash.purgeRestaurants([shop.id])).toBe(0);
    expect(await repo.trash.purgeVisits([visit.id])).toBe(0);
    expect(await repo.visits.listRecent()).toHaveLength(1);
  });

  it("統合すると、まとめた店の単独で消した記録も残した店へ移る", async () => {
    const { repo } = await setup();
    const keep = await repo.restaurants.create({ name: "残す", sourceType: "manual" });
    const drop = await repo.restaurants.create({ name: "まとめる", sourceType: "manual" });
    const visit = await repo.visits.addVisit({ restaurantId: drop.id });
    await repo.trash.trashVisits([visit.id]);
    await repo.transaction(() => repo.merges.absorb(keep.id, drop.id, 0));
    expect(await repo.restaurants.findById(keep.id)).toMatchObject({ visitCount: 0 });
    expect((await repo.trash.list()).visits[0]).toMatchObject({
      restaurantName: "残す",
      restaurantDeleted: false,
    });
    expect(await repo.trash.restoreVisits([visit.id])).toBe(1);
    expect(await repo.restaurants.findById(keep.id)).toMatchObject({ visitCount: 1 });
  });

  it("先行版のDBを移行しても、店・訪問・画像の参照が残る", async () => {
    const { db, sqlite, upgrade } = createOldTestDb(17);
    await seedTestOwner(db);
    sqlite.exec(`
      INSERT INTO restaurants (id, owner_id, name, source_type, thumbnail_url, pinned_at, visited, visit_count, created_at, updated_at)
        VALUES ('r1', '${TEST_OWNER_ID}', '旧版の店', 'manual', 'images/old.jpg', '2026-01-01T00:00:00.000Z', 1, 1, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z');
      INSERT INTO visits (id, owner_id, restaurant_id, visited_at, photo_uri, created_at)
        VALUES ('v1', '${TEST_OWNER_ID}', 'r1', '2026-01-02T03:00:00.000Z', 'images/visit.jpg', '2026-01-02T03:00:00.000Z');
    `);
    upgrade();
    const repo = createLocalSqliteRepository(db, owner);
    expect(await repo.restaurants.findById("r1")).toMatchObject({
      name: "旧版の店",
      pinnedAt: "2026-01-01T00:00:00.000Z",
      visitCount: 1,
    });
    expect(await repo.visits.listRecent()).toHaveLength(1);
    expect((await repo.images.listAll()).sort()).toEqual(["images/old.jpg", "images/visit.jpg"]);
  });
});
