import { SqliteAreaRepository } from "./areaRepository";
import { restaurants, restaurantAreas } from "./schema";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

describe("SqliteAreaRepository", () => {
  async function makeRepo() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    return { db, areas: new SqliteAreaRepository(db, async () => TEST_OWNER_ID) };
  }

  it("creates, links, counts, updates and deletes areas", async () => {
    const { db, areas } = await makeRepo();
    const shibuya = await areas.createArea("渋谷", "location", "#3B82F6");
    expect(shibuya.name).toBe("渋谷");

    const now = new Date().toISOString();
    await db.insert(restaurants).values({
      id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
      sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
    });
    await areas.setRestaurantAreas("r1", [shibuya.id]);

    const withCounts = await areas.listAreasWithCounts();
    expect(withCounts.find((a) => a.id === shibuya.id)?.restaurantCount).toBe(1);

    const renamed = await areas.updateArea(shibuya.id, { name: "渋谷駅" });
    expect(renamed.name).toBe("渋谷駅");

    await areas.deleteArea(shibuya.id);
    expect(await areas.listAreas()).toHaveLength(0);
    expect(await db.select().from(restaurantAreas)).toHaveLength(0);
  });

  it("rejects duplicated area names", async () => {
    const { areas } = await makeRepo();
    await areas.createArea("新宿");
    await expectConstraintError(areas.createArea("新宿"));
  });
});
