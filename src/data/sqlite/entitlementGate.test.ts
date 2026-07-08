import { SqliteAreaRepository } from "./areaRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { areas, restaurants } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import { FREE_LIMITS, LimitReachedError } from "@/services/entitlement/limits";
import type { db as Database } from "./client";

/**
 * docs/specs/pro-features.md #無料上限値 / docs/adr/0009 の作成上限ゲートを検証する。
 */

async function seedAreas(db: typeof Database, count: number): Promise<void> {
  const now = new Date().toISOString();
  for (let i = 0; i < count; i += 1) {
    await db
      .insert(areas)
      .values({ id: `area_${i}`, ownerId: TEST_OWNER_ID, name: `エリア${i}`, createdAt: now });
  }
}

describe("creation limit gate", () => {
  it("blocks a non-pro user from creating past the free area limit", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    await seedAreas(db, FREE_LIMITS.areas);
    const repo = new SqliteAreaRepository(db, async () => TEST_OWNER_ID, async () => false);

    await expect(repo.createArea("超過エリア")).rejects.toBeInstanceOf(LimitReachedError);
  });

  it("lets a pro user create past the free area limit", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    await seedAreas(db, FREE_LIMITS.areas);
    const repo = new SqliteAreaRepository(db, async () => TEST_OWNER_ID, async () => true);

    const created = await repo.createArea("超過エリア");
    expect(created.name).toBe("超過エリア");
  });

  it("does not count preset (is_system) rows toward the limit", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const now = new Date().toISOString();
    // システム行だけで上限を超えても、ユーザー作成分は 0 なので作成できる。
    for (let i = 0; i < FREE_LIMITS.areas + 5; i += 1) {
      await db.insert(areas).values({
        id: `sys_${i}`,
        ownerId: TEST_OWNER_ID,
        name: `システム${i}`,
        isSystem: 1,
        createdAt: now,
      });
    }
    const repo = new SqliteAreaRepository(db, async () => TEST_OWNER_ID, async () => false);
    const created = await repo.createArea("ユーザーエリア");
    expect(created.name).toBe("ユーザーエリア");
  });

  it("blocks a non-pro hall-of-fame transition past the limit but allows re-saving existing", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID, async () => false);

    const now = new Date().toISOString();
    for (let i = 0; i < FREE_LIMITS.hallOfFame; i += 1) {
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

    // 上限ちょうどの殿堂入りがある状態で、新しい店を殿堂入りにするのはブロック。
    const fresh = await repo.create({ name: "新しい店", sourceType: "manual" });
    await expect(repo.update(fresh.id, { hallOfFame: true })).rejects.toBeInstanceOf(
      LimitReachedError,
    );

    // 既に殿堂入りの店を再保存(true のまま)はブロックしない。
    const resaved = await repo.update("hof_0", { hallOfFame: true, memo: "再保存" });
    expect(resaved.hallOfFame).toBe(true);
  });
});
