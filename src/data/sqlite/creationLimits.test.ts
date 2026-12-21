import { SqliteAreaRepository } from "./areaRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteTagRepository } from "./tagRepository";
import { restaurants } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

/**
 * docs/specs/pro-features.md #無料のまま: 店舗・殿堂入り・ラベル(タグ/ジャンル/エリア)の
 * 作成数には無料でも上限を設けない。上限が復活しないよう回帰を固定する。
 */

describe("no creation limits for free users", () => {
  it("lets a free user create many labels of every kind", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const tags = new SqliteTagRepository(db, async () => TEST_OWNER_ID);
    const genres = new SqliteGenreRepository(db, async () => TEST_OWNER_ID);
    const areas = new SqliteAreaRepository(db, async () => TEST_OWNER_ID);

    for (let i = 0; i < 120; i += 1) {
      await tags.createTag(`タグ${i}`, "custom");
      await genres.createGenre(`ジャンル${i}`);
      await areas.createArea(`エリア${i}`);
    }

    expect((await areas.listAreasWithCounts()).length).toBe(120);
  });

  it("never limits hall-of-fame registrations for a non-pro user", async () => {
    // 殿堂入りは決定モード共通フィルタの条件そのもの(決定品質の中核)なので無料で無制限
    // (docs/specs/pro-features.md #無料のまま)。
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);

    const now = new Date().toISOString();
    for (let i = 0; i < 100; i += 1) {
      await db.insert(restaurants).values({
        id: `hof_${i}`,
        ownerId: TEST_OWNER_ID,
        name: `殿堂${i}`,
        searchName: `殿堂${i}`,
        sourceType: "manual",
        hallOfFame: 1,
        createdAt: now,
        updatedAt: now,
      });
    }

    const fresh = await repo.create({ name: "新しい店", sourceType: "manual" });
    const updated = await repo.update(fresh.id, { hallOfFame: true });
    expect(updated.hallOfFame).toBe(true);
  });
});
