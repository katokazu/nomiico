import { SqliteRestaurantRepository } from "@/data/sqlite/restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import type { db as Database } from "@/data/sqlite/client";

import { ValidationError, saveManual, updateManual } from "./saveService";

/**
 * docs/testing/strategy.md #MVPで必ずカバーするケース の保存/手動登録まわりを検証する。
 */

async function makeRepo(): Promise<SqliteRestaurantRepository> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
}

describe("saveManual", () => {
  it("saves with only a name (minimal manual entry)", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, { name: "焼鳥や" });

    expect(restaurant.name).toBe("焼鳥や");
    expect(restaurant.sourceType).toBe("manual");
    expect(restaurant.desireLevel).toBe(3);
  });

  it("rejects an empty name", async () => {
    const repo = await makeRepo();
    await expect(saveManual(repo, { name: "   " })).rejects.toBeInstanceOf(ValidationError);
  });

  it("detects source_type from a manually entered url", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "町中華",
      sourceUrls: ["https://tabelog.com/tokyo/A1301/A130101/13000000/"],
    });

    expect(restaurant.sourceType).toBe("tabelog");
  });

  it("keeps only non-empty url fields: first becomes sourceUrl, rest extraUrls", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "多URLの店",
      sourceUrls: [
        "  ",
        "https://tabelog.com/tokyo/A1301/",
        "",
        "https://www.instagram.com/p/abc/",
      ],
    });

    expect(restaurant.sourceUrl).toBe("https://tabelog.com/tokyo/A1301/");
    expect(restaurant.extraUrls).toEqual(["https://www.instagram.com/p/abc/"]);
  });

  it("saves a camera or image based entry as screenshot with a thumbnail", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "写真から登録",
      sourceType: "screenshot",
      thumbnailUrl: "file:///tmp/photo.jpg",
    });

    expect(restaurant.sourceType).toBe("screenshot");
    expect(restaurant.thumbnailUrl).toBe("file:///tmp/photo.jpg");
  });

  it("does not fetch remote metadata for a manually entered url", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "町中華",
      sourceUrls: ["https://example.com/shop"],
    });

    expect(restaurant.name).toBe("町中華");
    expect(restaurant.thumbnailUrl).toBeUndefined();
  });
});

describe("updateManual", () => {
  it("updates an existing restaurant", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, { name: "更新前" });

    const updated = await updateManual(repo, created.id, {
      name: "更新後",
      desireLevel: 5,
      priceRange: "3000円",
    });

    expect(updated.name).toBe("更新後");
    expect(updated.desireLevel).toBe(5);
    expect(updated.priceRange).toBe("3000円");
  });

  it("rejects clearing the name to empty", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, { name: "編集対象" });

    await expect(updateManual(repo, created.id, { name: "" })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("clears all urls when every url field is emptied", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, {
      name: "URL持ちの店",
      sourceUrls: ["https://tabelog.com/tokyo/A1301/", "https://example.com/"],
    });

    const updated = await updateManual(repo, created.id, {
      name: "URL持ちの店",
      sourceUrls: ["", "  "],
    });

    expect(updated.sourceUrl).toBeUndefined();
    expect(updated.extraUrls).toBeUndefined();
  });
});
