import { eq } from "drizzle-orm";

import { buildRestaurantsCsv } from "@/services/csv/exportCsv";
import type { Restaurant } from "@/domain/models";

import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { areas, genres, restaurants, tags } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * docs/specs/csv-import.md の取り込み(重複判定・スキップ・Undo)を検証する。
 */

async function makeRepos(): Promise<{
  db: typeof Database;
  imports: SqliteImportRepository;
  restaurantsRepo: SqliteRestaurantRepository;
}> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return {
    db,
    imports: new SqliteImportRepository(db, async () => TEST_OWNER_ID),
    restaurantsRepo: new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID),
  };
}

const MAPPING = { name: "Title", url: "URL", note: "Note" };

describe("SqliteImportRepository", () => {
  it("parses CSV into raw rows", async () => {
    const { imports } = await makeRepos();
    const rows = await imports.parseCsv("Title,URL\n焼鳥や,https://tabelog.com/a\n");
    expect(rows).toEqual([{ raw: { Title: "焼鳥や", URL: "https://tabelog.com/a" } }]);
  });

  it("imports new rows and detects source type from the url", async () => {
    const { imports, restaurantsRepo } = await makeRepos();
    const rows = await imports.parseCsv(
      "Title,URL,Note\n焼鳥や,https://tabelog.com/a,友達おすすめ\n手動店,,メモ\n",
    );
    const result = await imports.importBatch(rows, MAPPING);

    expect(result.created).toBe(2);
    expect(result.skipped).toBe(0);

    const list = await restaurantsRepo.list({ includeVisited: true });
    const byName = new Map(list.map((r) => [r.name, r]));
    expect(byName.get("焼鳥や")?.sourceType).toBe("tabelog");
    expect(byName.get("手動店")?.sourceType).toBe("manual");
  });

  it("skips rows duplicating an existing normalized url", async () => {
    const { imports, restaurantsRepo } = await makeRepos();
    await restaurantsRepo.create({ sourceUrl: "https://tabelog.com/a", sourceType: "tabelog" });

    const rows = await imports.parseCsv("Title,URL\nコピー,https://tabelog.com/a/\n新規,https://x.test/b\n");
    const result = await imports.importBatch(rows, MAPPING);

    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it("skips in-file duplicates and url-less title duplicates", async () => {
    const { imports } = await makeRepos();
    const rows = await imports.parseCsv(
      "Title,URL\n同じ,https://x.test/a\n同じ,https://x.test/a\nメモ店,\nメモ店,\n",
    );
    const result = await imports.importBatch(rows, MAPPING);
    expect(result.created).toBe(2);
    expect(result.skipped).toBe(2);
  });

  it("skips rows with neither title nor url (but other columns filled)", async () => {
    const { imports } = await makeRepos();
    // Note だけの行はパースでは残る(完全な空行ではない)が、取り込みでスキップする。
    const rows = await imports.parseCsv("Title,URL,Note\n,,メモだけ\nあり,,\n");
    const result = await imports.importBatch(rows, MAPPING);
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
  });

  it("restores a backup CSV round trip with labels and ratings", async () => {
    const { db, imports, restaurantsRepo } = await makeRepos();
    const source = {
      id: "r1",
      name: "焼鳥や",
      sourceUrl: "https://tabelog.com/x",
      extraUrls: ["https://insta.test/a"],
      sourceType: "tabelog",
      memo: "カウンターが良い",
      desireLevel: 4,
      favorite: true,
      personalRating: 5,
      hallOfFame: true,
      visited: true,
      visitCount: 2,
      archived: false,
      genres: [{ id: "g1", name: "焼鳥", isSystem: false }],
      areas: [{ id: "a1", name: "渋谷", isSystem: false }],
      tags: [{ id: "t1", name: "友人", category: "situation", isSystem: true }],
      lists: [{ id: "l1", name: "京都旅行" }],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as Restaurant;

    const csv = buildRestaurantsCsv([source]);
    const rows = await imports.parseCsv(csv);
    const result = await imports.importBackup(rows);
    expect(result.created).toBe(1);

    const list = await restaurantsRepo.list({ includeArchived: true, includeVisited: true });
    expect(list).toHaveLength(1);
    const restored = list[0];
    expect(restored.name).toBe("焼鳥や");
    expect(restored.personalRating).toBe(5);
    expect(restored.hallOfFame).toBe(true);
    expect(restored.visited).toBe(true);
    expect(restored.memo).toBe("カウンターが良い");
    expect(restored.genres.map((g) => g.name)).toEqual(["焼鳥"]);
    expect(restored.areas.map((a) => a.name)).toEqual(["渋谷"]);
    expect(restored.tags.map((t) => t.name)).toEqual(["友人"]);
    // リストも名前で作り直して所属を戻す(docs/specs/lists.md #データ要件)。
    expect(restored.lists.map((l) => l.name)).toEqual(["京都旅行"]);

    // ラベルマスタが名前で作成されている。
    const genreRows = await db.select().from(genres).where(eq(genres.ownerId, TEST_OWNER_ID));
    const areaRows = await db.select().from(areas).where(eq(areas.ownerId, TEST_OWNER_ID));
    const tagRows = await db.select().from(tags).where(eq(tags.ownerId, TEST_OWNER_ID));
    expect(genreRows.map((r) => r.name)).toContain("焼鳥");
    expect(areaRows.map((r) => r.name)).toContain("渋谷");
    expect(tagRows.map((r) => r.name)).toContain("友人");
  });

  it("reuses existing labels by name on restore (no duplicates)", async () => {
    const { db, imports } = await makeRepos();
    await db
      .insert(genres)
      .values({ id: "existing", ownerId: TEST_OWNER_ID, name: "焼鳥", createdAt: new Date().toISOString() });

    const source = {
      id: "r1",
      name: "店",
      sourceType: "manual",
      desireLevel: 3,
      favorite: false,
      personalRating: 0,
      hallOfFame: false,
      visited: false,
      visitCount: 0,
      archived: false,
      genres: [{ id: "g1", name: "焼鳥", isSystem: false }],
      areas: [],
      lists: [],
      tags: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as Restaurant;

    const rows = await imports.parseCsv(buildRestaurantsCsv([source]));
    await imports.importBackup(rows);

    const genreRows = await db.select().from(genres).where(eq(genres.ownerId, TEST_OWNER_ID));
    expect(genreRows.filter((r) => r.name === "焼鳥")).toHaveLength(1);
  });

  it("puts Takeout rows into the active list and reports it", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    const listsRepo = new SqliteListRepository(db, owner);
    const trip = await listsRepo.createList("京都旅行");
    await listsRepo.setActiveListId(trip.id);
    const imports = new SqliteImportRepository(db, owner, () => listsRepo.getActiveListId());
    const restaurantsRepo = new SqliteRestaurantRepository(db, owner, () =>
      listsRepo.getActiveListId(),
    );

    const rows = await imports.parseCsv("Title,URL\n湯豆腐,https://tabelog.com/kyoto\n");
    const result = await imports.importBatch(rows, MAPPING);

    expect(result.addedToList).toBe("京都旅行");
    const inList = await restaurantsRepo.list({ includeVisited: true });
    expect(inList.map((r) => r.name)).toEqual(["湯豆腐"]);
  });

  it("does not report a list when 'all' is active", async () => {
    const { imports } = await makeRepos();
    const rows = await imports.parseCsv("Title,URL\n湯豆腐,https://tabelog.com/kyoto\n");
    const result = await imports.importBatch(rows, MAPPING);
    expect(result.addedToList).toBeUndefined();
  });

  it("undoes a batch, deleting only its created rows", async () => {
    const { db, imports, restaurantsRepo } = await makeRepos();
    await restaurantsRepo.create({ sourceUrl: "https://keep.test", sourceType: "web" });

    const rows = await imports.parseCsv("Title,URL\nA,https://x.test/a\nB,https://x.test/b\n");
    const result = await imports.importBatch(rows, MAPPING);
    expect(result.created).toBe(2);

    await imports.undoBatch(result.batchId);

    const remaining = await db.select().from(restaurants).where(eq(restaurants.ownerId, TEST_OWNER_ID));
    expect(remaining).toHaveLength(1);
    expect(remaining[0].sourceUrl).toBe("https://keep.test");
  });
});
