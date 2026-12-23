import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { areas, genres, restaurantAreas, restaurantGenres, restaurants } from "./schema";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * docs/testing/strategy.md #MVPで必ずカバーするケース の restaurants まわりを検証する。
 */

async function makeRepo(): Promise<SqliteRestaurantRepository> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
}

async function linkGenre(
  db: typeof Database,
  ownerId: string,
  restaurantId: string,
  name: string,
): Promise<string> {
  const [g] = await db
    .insert(genres)
    .values({ id: `g_${name}`, ownerId, name, createdAt: new Date().toISOString() })
    .onConflictDoNothing()
    .returning();
  const gid = g?.id ?? `g_${name}`;
  await db.insert(restaurantGenres).values({ restaurantId, genreId: gid }).onConflictDoNothing();
  return gid;
}

async function linkArea(
  db: typeof Database,
  ownerId: string,
  restaurantId: string,
  name: string,
): Promise<string> {
  const [a] = await db
    .insert(areas)
    .values({ id: `a_${name}`, ownerId, name, createdAt: new Date().toISOString() })
    .onConflictDoNothing()
    .returning();
  const aid = a?.id ?? `a_${name}`;
  await db.insert(restaurantAreas).values({ restaurantId, areaId: aid }).onConflictDoNothing();
  return aid;
}

describe("SqliteRestaurantRepository", () => {
  it("saves a restaurant with minimal data (manual)", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "焼鳥や", sourceType: "manual" });

    expect(created.name).toBe("焼鳥や");
    expect(created.desireLevel).toBe(3);
    expect(created.favorite).toBe(false);
    expect(created.hallOfFame).toBe(false);
    expect(created.archived).toBe(false);
    expect(created.visited).toBe(false);
    expect(created.tags).toEqual([]);
  });

  it("keeps the source url even when the name is missing", async () => {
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

  it("finds multiple restaurants at once with labels resolved (N+1 avoidance)", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const first = await repo.create({ name: "一号店", sourceType: "manual" });
    const second = await repo.create({ name: "二号店", sourceType: "manual" });
    await linkGenre(db, TEST_OWNER_ID, second.id, "焼肉");

    const found = await repo.findByIds([first.id, second.id, "missing-id"]);

    // 見つからないIDは黙って除かれ、ラベルはfindByIdと同じく解決される。
    expect(found.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
    expect(found.find((r) => r.id === second.id)?.genres.map((g) => g.name)).toEqual(["焼肉"]);
  });

  it("returns an empty list without querying when no ids are given", async () => {
    const repo = await makeRepo();
    expect(await repo.findByIds([])).toEqual([]);
  });

  it("does not return restaurants owned by someone else in findByIds", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    await seedTestOwner(db, "other-owner");
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const mine = await repo.create({ name: "自分の店", sourceType: "manual" });
    const otherRepo = new SqliteRestaurantRepository(db, async () => "other-owner");
    const theirs = await otherRepo.create({ name: "他人の店", sourceType: "manual" });

    const found = await repo.findByIds([mine.id, theirs.id]);
    expect(found.map((r) => r.id)).toEqual([mine.id]);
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
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    await repo.create({ name: "渋谷の店", sourceType: "manual" });
    const shibuyaRestaurant = (await repo.list({})).find((r) => r.name === "渋谷の店")!;
    const shibuyaAreaId = await linkArea(db, TEST_OWNER_ID, shibuyaRestaurant.id, "渋谷");

    const results = await repo.pickCandidates({ areaIds: [shibuyaAreaId] });
    expect(results.map((r) => r.id)).toContain(shibuyaRestaurant.id);
  });

  it("counts candidates by area/genre without loading restaurant rows", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const shibuya = await repo.create({ name: "渋谷焼鳥", sourceType: "manual" });
    await linkArea(db, TEST_OWNER_ID, shibuya.id, "渋谷");
    await linkGenre(db, TEST_OWNER_ID, shibuya.id, "焼鳥");
    const ginza = await repo.create({ name: "銀座寿司", sourceType: "manual" });
    await linkArea(db, TEST_OWNER_ID, ginza.id, "銀座");
    await linkGenre(db, TEST_OWNER_ID, ginza.id, "寿司");
    await repo.update(ginza.id, { visited: true });

    expect(await repo.countCandidates({})).toBe(2);
    expect(await repo.countCandidates({ excludeVisited: true })).toBe(1);
    // 存在しないエリアIDでは0件になる
    expect(await repo.countCandidates({ areaIds: ["a_新宿(存在しないID)"] })).toBe(0);
  });

  it("filters candidates by any of genreIds/areaIds", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const now = new Date().toISOString();
    for (const id of ["r1", "r2", "r3"]) {
      await db.insert(restaurants).values({
        id,
        ownerId: TEST_OWNER_ID,
        name: id,
        searchName: id,
        sourceType: "manual",
        desireLevel: 3,
        createdAt: now,
        updatedAt: now,
      });
    }
    const sushi = await linkGenre(db, TEST_OWNER_ID, "r1", "寿司");
    const yakitori = await linkGenre(db, TEST_OWNER_ID, "r2", "焼鳥");
    await linkGenre(db, TEST_OWNER_ID, "r3", "ラーメン");

    const picked = await repo.pickCandidates({ genreIds: [sushi, yakitori] });
    expect(picked.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
    expect(await repo.countCandidates({ genreIds: [sushi] })).toBe(1);

    // toRestaurantのgenres/areas populate(JOIN読み込み)が実際に効いていることも確認する。
    const r1 = picked.find((r) => r.id === "r1")!;
    expect(r1.genres.map((g) => g.name)).toContain("寿司");
    const r2 = picked.find((r) => r.id === "r2")!;
    expect(r2.genres.map((g) => g.name)).toContain("焼鳥");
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
    await repo.update(high.id, { personalRating: 5 });
    // lowはrating未評価(0)のまま

    // 行きたい度の下限
    expect(
      (await repo.pickCandidates({ desireLevelMin: 3 })).map((r) => r.id),
    ).toEqual([high.id]);
    // 行きたい度の上限
    expect(
      (await repo.pickCandidates({ desireLevelMax: 2 })).map((r) => r.id),
    ).toEqual([low.id]);
    // 個人的評価の下限は未評価を含まない
    expect(
      (await repo.pickCandidates({ personalRatingMin: 1 })).map((r) => r.id),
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

  it("narrows candidates and search results to favorites", async () => {
    const repo = await makeRepo();
    const liked = await repo.create({ name: "好きな店", sourceType: "manual" });
    await repo.create({ name: "ふつうの店", sourceType: "manual" });
    await repo.update(liked.id, { favorite: true });

    expect((await repo.pickCandidates({ favoriteOnly: true })).map((r) => r.id)).toEqual([
      liked.id,
    ]);
    expect((await repo.search({ favoriteOnly: true })).map((r) => r.id)).toEqual([liked.id]);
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
    const updated = await repo.update(created.id, { desireLevel: 5 });

    expect(updated.desireLevel).toBe(5);
  });

  it("updates favorite and hall of fame independently", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "評価テスト", sourceType: "manual" });
    const updated = await repo.update(created.id, { favorite: true, hallOfFame: true });

    expect(updated.favorite).toBe(true);
    expect(updated.hallOfFame).toBe(true);

    const cleared = await repo.update(created.id, { favorite: false, hallOfFame: false });
    expect(cleared.favorite).toBe(false);
    expect(cleared.hallOfFame).toBe(false);
  });

  it("clears optional metadata (priceRange/thumbnailUrl/memo) when the key is passed as undefined", async () => {
    const repo = await makeRepo();
    const created = await repo.create({ name: "クリアテスト", sourceType: "manual" });
    await repo.update(created.id, {
      priceRange: "5000",
      thumbnailUrl: "file:///photo.jpg",
      memo: "タンが名物",
    });

    const cleared = await repo.update(created.id, {
      priceRange: undefined,
      thumbnailUrl: undefined,
      memo: undefined,
    });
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
    await repo.update(created.id, { priceRange: "5000" });

    const kept = await repo.update(created.id, { desireLevel: 5 });
    expect(kept.priceRange).toBe("5000");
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

  it("searches with attribute conditions (genreIds + hall of fame)", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const hall = await repo.create({ name: "殿堂焼肉", sourceType: "manual" });
    const yakinikuId = await linkGenre(db, TEST_OWNER_ID, hall.id, "焼肉");
    await repo.update(hall.id, { hallOfFame: true, visited: true });
    const plain = await repo.create({ name: "ふつう焼肉", sourceType: "manual" });
    await linkGenre(db, TEST_OWNER_ID, plain.id, "焼肉");

    expect(
      (await repo.search({ genreIds: [yakinikuId] })).map((r) => r.id).sort(),
    ).toEqual([hall.id, plain.id].sort());
    expect(
      (await repo.search({ genreIds: [yakinikuId], hallOfFameOnly: true })).map((r) => r.id),
    ).toEqual([hall.id]);
  });

  it("searches by rating ranges, including visited restaurants and combined with name", async () => {
    const repo = await makeRepo();
    const low = await repo.create({ name: "焼鳥 低", sourceType: "manual", desireLevel: 1 });
    const high = await repo.create({ name: "焼鳥 高", sourceType: "manual", desireLevel: 5 });
    const visited = await repo.create({ name: "寿司 済", sourceType: "manual", desireLevel: 4 });
    await repo.update(high.id, { personalRating: 5 });
    await repo.update(visited.id, { visited: true, personalRating: 3 });

    // 訪問済みも母集合に含む(決定モードと違い既定で除外しない)
    expect(
      (await repo.search({ desireLevelMin: 4 })).map((r) => r.id).sort(),
    ).toEqual([high.id, visited.id].sort());
    expect((await repo.search({ desireLevelMax: 2 })).map((r) => r.id)).toEqual([low.id]);
    expect((await repo.search({ personalRatingMin: 4 })).map((r) => r.id)).toEqual([high.id]);
    // 上限0は未評価のみ
    expect((await repo.search({ personalRatingMax: 0 })).map((r) => r.id)).toEqual([low.id]);
    // 両端を含む範囲
    expect(
      (await repo.search({ personalRatingMin: 3, personalRatingMax: 3 })).map((r) => r.id),
    ).toEqual([visited.id]);
    // 店名とのAND
    expect(
      (await repo.search({ nameQuery: "焼鳥", desireLevelMin: 3 })).map((r) => r.id),
    ).toEqual([high.id]);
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

  it("まとめてラベルを付けても、いまの関連を残し、重ねず、失敗したら1件も付けない (B9)", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
    const a = await repo.create({ name: "A", sourceType: "manual" });
    const b = await repo.create({ name: "B", sourceType: "manual" });
    const now = new Date().toISOString();
    await db.insert(areas).values([
      { id: "shibuya", ownerId: TEST_OWNER_ID, name: "渋谷", createdAt: now },
      { id: "ebisu", ownerId: TEST_OWNER_ID, name: "恵比寿", createdAt: now },
    ]);
    await db.insert(restaurantAreas).values({ restaurantId: a.id, areaId: "ebisu" });

    await repo.addLabels([a.id, b.id], { tagIds: [], areaIds: ["shibuya", "ebisu"] });
    await repo.addLabels([a.id], { tagIds: [], areaIds: ["shibuya"] });
    const areaNames = async (id: string) =>
      (await repo.findById(id))?.areas.map((area) => area.id).sort();
    expect(await areaNames(a.id)).toEqual(["ebisu", "shibuya"]);
    expect(await areaNames(b.id)).toEqual(["ebisu", "shibuya"]);

    const c = await repo.create({ name: "C", sourceType: "manual" });
    await expectConstraintError(
      repo.addLabels([c.id], { tagIds: [], areaIds: ["shibuya", "存在しないエリア"] }),
    );
    expect(await areaNames(c.id)).toEqual([]);
  });
});
