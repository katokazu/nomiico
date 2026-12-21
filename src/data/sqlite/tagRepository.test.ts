import { SqliteRestaurantRepository } from "./restaurantRepository";
import { restaurantTags, restaurants } from "./schema";
import { SqliteTagRepository } from "./tagRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

describe("SqliteTagRepository", () => {
  async function makeRepos() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    return {
      db,
      tags: new SqliteTagRepository(db, owner),
      restaurants: new SqliteRestaurantRepository(db, owner),
    };
  }

  it("seeds only situation (scene) presets and is idempotent", async () => {
    const { tags } = await makeRepos();
    await tags.seedSystemTags();
    await tags.seedSystemTags();

    const all = await tags.listTags();
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((tag) => tag.isSystem)).toBe(true);
    // プリセットはシーンのみ。
    expect(all.every((tag) => tag.category === "situation")).toBe(true);
    const names = all.map((tag) => tag.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(7);
    expect(names).toEqual(
      expect.arrayContaining(["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"]),
    );
    expect(all.find((tag) => tag.name === "商談")?.icon).toBe("briefcase");
    expect(all.find((tag) => tag.name === "商談")?.color).toBe("#64748B");
    expect(all.find((tag) => tag.name === "宴会")?.icon).toBe("beer");
  });

  it("creates a user tag with icon and color and attaches it to a restaurant", async () => {
    const { tags, restaurants } = await makeRepos();
    const tag = await tags.createTag("駅近", "custom", "train", "#3B82F6");
    const restaurant = await restaurants.create({ name: "タグ付けテスト", sourceType: "manual" });

    await tags.setRestaurantTags(restaurant.id, [tag.id]);

    const found = await restaurants.findById(restaurant.id);
    expect(found?.tags.map((t) => t.id)).toEqual([tag.id]);
    expect(found?.tags[0].icon).toBe("train");
    expect(found?.tags[0].color).toBe("#3B82F6");
  });

  it("replaces restaurant tags on subsequent calls", async () => {
    const { tags, restaurants } = await makeRepos();
    const tagA = await tags.createTag("個室", "custom");
    const tagB = await tags.createTag("駅近", "custom");
    const restaurant = await restaurants.create({ name: "付け替えテスト", sourceType: "manual" });

    await tags.setRestaurantTags(restaurant.id, [tagA.id]);
    await tags.setRestaurantTags(restaurant.id, [tagB.id]);

    const found = await restaurants.findById(restaurant.id);
    expect(found?.tags.map((t) => t.id)).toEqual([tagB.id]);
  });

  it("updates, counts and deletes tags", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const tags = new SqliteTagRepository(db, async () => TEST_OWNER_ID);
    const created = await tags.createTag("落ち着く", "custom", "cafe", "#8B5CF6");

    const now = new Date().toISOString();
    await db.insert(restaurants).values({
      id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
      sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
    });
    await tags.setRestaurantTags("r1", [created.id]);

    const withCounts = await tags.listTagsWithCounts();
    expect(withCounts.find((t) => t.id === created.id)?.restaurantCount).toBe(1);

    const renamed = await tags.updateTag(created.id, { name: "しっとり" });
    expect(renamed.name).toBe("しっとり");

    await tags.deleteTag(created.id);
    expect((await tags.listTags()).find((t) => t.id === created.id)).toBeUndefined();
    expect(await db.select().from(restaurantTags)).toHaveLength(0);
  });
});
