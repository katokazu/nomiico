import { eq } from "drizzle-orm";

import { restaurants } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import { withTransaction } from "./transaction";
import type { db as Database } from "./client";

/**
 * 書き込みをまとめるトランザクションヘルパ (src/data/sqlite/transaction.ts)。
 * 複数ステートメントが1コミットになること、失敗時に何も残らないことを検証する。
 */

async function makeDb(): Promise<typeof Database> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return db;
}

function insertRestaurant(db: typeof Database, id: string) {
  const now = new Date().toISOString();
  return db.insert(restaurants).values({
    id,
    ownerId: TEST_OWNER_ID,
    name: id,
    searchName: id,
    sourceType: "manual",
    createdAt: now,
    updatedAt: now,
  });
}

describe("withTransaction", () => {
  it("commits every statement in the task", async () => {
    const db = await makeDb();

    await withTransaction(db, async () => {
      await insertRestaurant(db, "a");
      await insertRestaurant(db, "b");
    });

    const rows = await db.select().from(restaurants);
    expect(rows.map((row) => row.id).sort()).toEqual(["a", "b"]);
  });

  it("returns the value produced by the task", async () => {
    const db = await makeDb();
    const result = await withTransaction(db, async () => {
      await insertRestaurant(db, "a");
      return "done";
    });
    expect(result).toBe("done");
  });

  it("rolls back earlier statements when the task throws", async () => {
    const db = await makeDb();

    await expect(
      withTransaction(db, async () => {
        await insertRestaurant(db, "a");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    // 途中まで書けていた行も残さない(店舗保存が半端な状態で終わらないことの担保)。
    expect(await db.select().from(restaurants)).toEqual([]);
  });

  it("keeps working after a failed transaction", async () => {
    const db = await makeDb();

    await expect(
      withTransaction(db, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    await withTransaction(db, () => insertRestaurant(db, "a"));
    expect(await db.select().from(restaurants).where(eq(restaurants.id, "a"))).toHaveLength(1);
  });

  it("serializes concurrent transactions instead of nesting BEGIN", async () => {
    const db = await makeDb();

    // ネストしたBEGINはSQLiteが拒否する。同時に呼ばれても直列化されることを確かめる。
    await Promise.all([
      withTransaction(db, () => insertRestaurant(db, "a")),
      withTransaction(db, () => insertRestaurant(db, "b")),
      withTransaction(db, () => insertRestaurant(db, "c")),
    ]);

    const rows = await db.select().from(restaurants);
    expect(rows.map((row) => row.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("does not let one failing transaction block the queue", async () => {
    const db = await makeDb();

    const results = await Promise.allSettled([
      withTransaction(db, () => insertRestaurant(db, "a")),
      withTransaction(db, async () => {
        throw new Error("boom");
      }),
      withTransaction(db, () => insertRestaurant(db, "c")),
    ]);

    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    const rows = await db.select().from(restaurants);
    expect(rows.map((row) => row.id).sort()).toEqual(["a", "c"]);
  });
});
