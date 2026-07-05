import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * docs/testing/strategy.md #MVPで必ずカバーするケース の restaurants まわりを検証する。
 */

async function makeRepo(): Promise<SqliteRestaurantRepository> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
}

describe("SqliteRestaurantRepository", () => {
  it("saves a restaurant with minimal data (manual)", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "焼鳥や", sourceType: "manual" });

    expect(created.name).toBe("焼鳥や");
    expect(created.desireLevel).toBe(3);
    expect(created.favoriteLevel).toBe(0);
    expect(created.hallOfFame).toBe(false);
    expect(created.archived).toBe(false);
    expect(created.visited).toBe(false);
    expect(created.tags).toEqual([]);
  });

  it("keeps the source url even when the name is missing (OGP failure)", async () => {
    const repo = await makeRepo();
    const created = await repo.create({
      sourceUrl: "https://example.com/shop",
      sourceType: "web",
    });

    expect(created.sourceUrl).toBe("https://example.com/shop");
    expect(created.name).toBe("名称未設定");
  });

  it("stores and clears extra urls, and clears source url with an explicit key", async () => {
    const repo = await makeRepo();
    const created = await repo.create({
      sourceUrl: "https://example.com/shop",
      sourceType: "web",
    });

    const withExtras = await repo.update(created.id, {
      extraUrls: ["https://tabelog.com/tokyo/A1301/", "https://www.instagram.com/p/abc/"],
    });
    expect(withExtras.extraUrls).toEqual([
      "https://tabelog.com/tokyo/A1301/",
      "https://www.instagram.com/p/abc/",
    ]);

    const cleared = await repo.update(created.id, { sourceUrl: undefined, extraUrls: [] });
    expect(cleared.sourceUrl).toBeUndefined();
    expect(cleared.normalizedUrl).toBeUndefined();
    expect(cleared.extraUrls).toBeUndefined();
  });

  it("finds an existing restaurant by normalized url instead of creating a duplicate", async () => {
    const repo = await makeRepo();
    const created = await repo.create({
      sourceUrl: "https://example.com/shop/?utm_source=ig",
      sourceType: "web",
    });

    const found = await repo.findByNormalizedUrl("https://example.com/shop");
    expect(found?.id).toBe(created.id);
  });

  it("lists saved restaurants excluding archived/visited by default", async () => {
    const repo = await makeRepo();
    const kept = await repo.create({ name: "残る店", sourceType: "manual" });
    const archived = await repo.create({ name: "アーカイブ店", sourceType: "manual" });
    await repo.setArchived(archived.id, true);

    const list = await repo.list({});
    expect(list.map((r) => r.id)).toEqual([kept.id]);
  });

  it("filters candidates and does not return an empty set when unrelated fields are missing", async () => {
    const repo = await makeRepo();
    await repo.create({ name: "渋谷の店", sourceType: "manual" });
    const shibuya = await repo.update(
      (await repo.list({})).find((r) => r.name === "渋谷の店")!.id,
      { area: "渋谷" },
    );

    const results = await repo.pickCandidates({ area: "渋谷" });
    expect(results.map((r) => r.id)).toContain(shibuya.id);
  });

  it("counts candidates and derives filter options without loading restaurant rows", async () => {
    const repo = await makeRepo();
    const shibuya = await repo.create({ name: "渋谷焼鳥", sourceType: "manual" });
    await repo.update(shibuya.id, { area: "渋谷", genre: "焼鳥" });
    const ginza = await repo.create({ name: "銀座寿司", sourceType: "manual" });
    await repo.update(ginza.id, { area: "銀座", genre: "寿司", visited: true });

    expect(await repo.countCandidates({})).toBe(2);
    expect(await repo.countCandidates({ excludeVisited: true })).toBe(1);
    expect(await repo.countCandidates({ area: "新宿" })).toBe(0);
    await expect(repo.listCandidateFilterOptions()).resolves.toEqual({
      areas: ["渋谷", "銀座"],
      genres: ["寿司", "焼鳥"],
    });
  });

  it("can limit candidates using the decision prefilter order", async () => {
    const repo = await makeRepo();
    const low = await repo.create({ name: "低スコア", sourceType: "manual", desireLevel: 1 });
    const high = await repo.create({ name: "高スコア", sourceType: "manual", desireLevel: 5 });
    const middle = await repo.create({ name: "中スコア", sourceType: "manual", desireLevel: 4 });

    const candidates = await repo.pickCandidates(
      {},
      { limit: 2, orderBy: "decisionPrefilter" },
    );

    expect(candidates.map((candidate) => candidate.id).sort()).toEqual(
      [high.id, middle.id].sort(),
    );
    expect(candidates.some((candidate) => candidate.id === low.id)).toBe(false);
  });

  it("filters candidates to hall-of-fame only without excluding visited restaurants", async () => {
    const repo = await makeRepo();
    const legend = await repo.create({ name: "殿堂の店", sourceType: "manual" });
    await repo.update(legend.id, { hallOfFame: true, visited: true });
    const normal = await repo.create({ name: "ふつうの店", sourceType: "manual" });

    const results = await repo.pickCandidates({ hallOfFame: true });
    expect(results.map((r) => r.id)).toEqual([legend.id]);

    // 既定では訪問済みも含む
    const defaults = await repo.pickCandidates({});
    expect(defaults.map((r) => r.id).sort()).toEqual([legend.id, normal.id].sort());

    // excludeVisited指定時のみ訪問済みを除外する
    const unvisitedOnly = await repo.pickCandidates({ excludeVisited: true });
    expect(unvisitedOnly.map((r) => r.id)).toEqual([normal.id]);

    // visitedOnly指定時は訪問済みのみを返す
    const visitedOnly = await repo.pickCandidates({ visitedOnly: true });
    expect(visitedOnly.map((r) => r.id)).toEqual([legend.id]);

    // 殿堂入り指定時は訪問済み除外を適用しない(両立しないため)
    const hofWithExclude = await repo.pickCandidates({ hallOfFame: true, excludeVisited: true });
    expect(hofWithExclude.map((r) => r.id)).toEqual([legend.id]);
  });

  it("filters candidates by rating ranges (min/max inclusive, 0 includes unrated)", async () => {
    const repo = await makeRepo();
    const low = await repo.create({ name: "評価低", sourceType: "manual", desireLevel: 1 });
    const high = await repo.create({ name: "評価高", sourceType: "manual", desireLevel: 5 });
    await repo.update(high.id, { favoriteLevel: 4, personalRating: 5 });
    // lowはfavorite/rating未評価(0)のまま

    // 行きたい度の下限
    expect(
      (await repo.pickCandidates({ desireLevelMin: 3 })).map((r) => r.id),
    ).toEqual([high.id]);
    // 行きたい度の上限
    expect(
      (await repo.pickCandidates({ desireLevelMax: 2 })).map((r) => r.id),
    ).toEqual([low.id]);
    // お気に入り度: 下限0(未指定)は未評価も含む
    expect(
      (await repo.pickCandidates({ favoriteLevelMin: 1 })).map((r) => r.id),
    ).toEqual([high.id]);
    // 個人的評価: 上限0は未評価のみ
    expect(
      (await repo.pickCandidates({ personalRatingMax: 0 })).map((r) => r.id),
    ).toEqual([low.id]);
    // 範囲(両端含む)
    expect(
      (await repo.pickCandidates({ desireLevelMin: 1, desireLevelMax: 5 }))
        .map((r) => r.id)
        .sort(),
    ).toEqual([low.id, high.id].sort());
  });

  it("excludes archived restaurants from decision candidates", async () => {
    const repo = await makeRepo();
    const restaurant = await repo.create({ name: "行かない店", sourceType: "manual" });
    await repo.setArchived(restaurant.id, true);

    const candidates = await repo.pickCandidates({});
    expect(candidates.map((r) => r.id)).not.toContain(restaurant.id);
  });

  it("updates desire level and other fields", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "更新テスト", sourceType: "manual" });
    const updated = await repo.update(created.id, { desireLevel: 5, genre: "焼肉" });

    expect(updated.desireLevel).toBe(5);
    expect(updated.genre).toBe("焼肉");
  });

  it("updates favorite level and hall of fame", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "評価テスト", sourceType: "manual" });
    const updated = await repo.update(created.id, { favoriteLevel: 4, hallOfFame: true });

    expect(updated.favoriteLevel).toBe(4);
    expect(updated.hallOfFame).toBe(true);

    const cleared = await repo.update(created.id, { favoriteLevel: 0, hallOfFame: false });
    expect(cleared.favoriteLevel).toBe(0);
    expect(cleared.hallOfFame).toBe(false);
  });

  it("clears optional metadata (genre/area/priceRange/thumbnailUrl/memo) when the key is passed as undefined", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "クリアテスト", sourceType: "manual" });
    await repo.update(created.id, {
      genre: "焼肉",
      area: "渋谷",
      priceRange: "5000",
      thumbnailUrl: "file:///photo.jpg",
      memo: "タンが名物",
    });

    const cleared = await repo.update(created.id, {
      genre: undefined,
      area: undefined,
      priceRange: undefined,
      thumbnailUrl: undefined,
      memo: undefined,
    });
    expect(cleared.genre).toBeUndefined();
    expect(cleared.area).toBeUndefined();
    expect(cleared.priceRange).toBeUndefined();
    expect(cleared.thumbnailUrl).toBeUndefined();
    expect(cleared.memo).toBeUndefined();
  });

  it("updates and keeps restaurant memo", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "メモテスト", sourceType: "manual" });
    const updated = await repo.update(created.id, { memo: "予約は電話のみ" });
    expect(updated.memo).toBe("予約は電話のみ");

    // memoキーを渡さない更新では保持される
    const kept = await repo.update(created.id, { desireLevel: 4 });
    expect(kept.memo).toBe("予約は電話のみ");
  });

  it("does not clear optional metadata when the key is omitted", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "保持テスト", sourceType: "manual" });
    await repo.update(created.id, { genre: "焼肉", area: "渋谷" });

    const kept = await repo.update(created.id, { desireLevel: 5 });
    expect(kept.genre).toBe("焼肉");
    expect(kept.area).toBe("渋谷");
  });

  it("clears last_suggested_at when undefined is passed explicitly (skip undo)", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "スキップ店", sourceType: "manual" });
    const skipped = await repo.update(created.id, {
      lastSuggestedAt: "2026-07-02T03:00:00.000Z",
    });
    expect(skipped.lastSuggestedAt).toBe("2026-07-02T03:00:00.000Z");

    const restored = await repo.update(created.id, { lastSuggestedAt: undefined });
    expect(restored.lastSuggestedAt).toBeUndefined();
  });

  it("searches by partial name including visited restaurants, newest-updated first", async () => {
    const repo = await makeRepo();
    const yakitori = await repo.create({ name: "炭火焼鳥 とり吉", sourceType: "manual" });
    await repo.create({ name: "ラーメン花月", sourceType: "manual" });
    const visitedYakitori = await repo.create({ name: "焼鳥スタンド", sourceType: "manual" });
    await repo.update(visitedYakitori.id, { visited: true });

    const results = await repo.search({ nameQuery: "焼鳥" });
    // 更新順(desc): visitedYakitoriはupdateで新しくなっている
    expect(results.map((r) => r.id)).toEqual([visitedYakitori.id, yakitori.id]);

    expect((await repo.search({ nameQuery: "焼鳥", excludeVisited: true })).map((r) => r.id)).toEqual([
      yakitori.id,
    ]);
    expect((await repo.search({ nameQuery: "焼鳥", visitedOnly: true })).map((r) => r.id)).toEqual([
      visitedYakitori.id,
    ]);
  });

  it("keeps the normalized search name in sync when the restaurant name changes", async () => {
    const repo = await makeRepo();
    const restaurant = await repo.create({ name: "ＡＢＣバル", sourceType: "manual" });

    expect((await repo.search({ nameQuery: "abc" })).map((r) => r.id)).toEqual([restaurant.id]);

    await repo.update(restaurant.id, { name: "ピザ食堂" });

    expect(await repo.search({ nameQuery: "abc" })).toHaveLength(0);
    expect((await repo.search({ nameQuery: "ピザ" })).map((r) => r.id)).toEqual([restaurant.id]);
  });

  it("searches with attribute conditions (genre + hall of fame)", async () => {
    const repo = await makeRepo();
    const hall = await repo.create({ name: "殿堂焼肉", sourceType: "manual" });
    await repo.update(hall.id, { genre: "焼肉", hallOfFame: true, visited: true });
    const plain = await repo.create({ name: "ふつう焼肉", sourceType: "manual" });
    await repo.update(plain.id, { genre: "焼肉" });

    expect((await repo.search({ genre: "焼肉" })).map((r) => r.id).sort()).toEqual(
      [hall.id, plain.id].sort(),
    );
    expect((await repo.search({ genre: "焼肉", hallOfFameOnly: true })).map((r) => r.id)).toEqual([
      hall.id,
    ]);
  });

  it("sorts search results by rating keys in both directions", async () => {
    const repo = await makeRepo();
    const low = await repo.create({ name: "低評価", sourceType: "manual", desireLevel: 1 });
    const high = await repo.create({ name: "高評価", sourceType: "manual", desireLevel: 5 });

    expect(
      (await repo.search({}, { key: "desireLevel", direction: "desc" })).map((r) => r.id),
    ).toEqual([high.id, low.id]);
    expect(
      (await repo.search({}, { key: "desireLevel", direction: "asc" })).map((r) => r.id),
    ).toEqual([low.id, high.id]);
  });

  it("sorts search results by budget and last visit, keeping unset rows last", async () => {
    const repo = await makeRepo();
    const cheap = await repo.create({ name: "安い店", sourceType: "manual" });
    await repo.update(cheap.id, { priceRange: "3000" });
    const pricey = await repo.create({ name: "高い店", sourceType: "manual" });
    await repo.update(pricey.id, { priceRange: "10000" });
    const unset = await repo.create({ name: "予算未設定", sourceType: "manual" });

    expect((await repo.search({}, { key: "budget", direction: "asc" })).map((r) => r.id)).toEqual([
      cheap.id,
      pricey.id,
      unset.id,
    ]);
    expect((await repo.search({}, { key: "budget", direction: "desc" })).map((r) => r.id)).toEqual([
      pricey.id,
      cheap.id,
      unset.id,
    ]);

    await repo.update(cheap.id, { lastVisitedAt: "2026-06-01T00:00:00.000Z" });
    await repo.update(pricey.id, { lastVisitedAt: "2026-07-01T00:00:00.000Z" });
    expect(
      (await repo.search({}, { key: "lastVisitedAt", direction: "desc" })).map((r) => r.id),
    ).toEqual([pricey.id, cheap.id, unset.id]);
  });

  it("deletes a restaurant", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "削除テスト", sourceType: "manual" });
    await repo.delete(created.id);

    expect(await repo.findById(created.id)).toBeNull();
  });

  it("deletes a restaurant that was decided in a session (FK reference cleared)", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    const repo = new SqliteRestaurantRepository(db, owner);
    const decisions = new SqliteDecisionRepository(db, repo, owner);

    const created = await repo.create({ name: "決定済み削除テスト", sourceType: "manual" });
    const session = await decisions.startSession("gacha", {});
    await decisions.complete(session.id, created.id);

    await repo.delete(created.id);

    expect(await repo.findById(created.id)).toBeNull();
    // セッションは決定履歴として残り、参照だけ外れている。
    const after = await decisions.getSession(session.id);
    expect(after.decidedRestaurantId).toBeUndefined();
  });
});
