import { checkBackupCsv } from "@/services/csv/checkCsv";

import { createLocalSqliteRepository } from "./localRepository";
import { buildRescueCsv, readRescueInfo } from "./rescue";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

/** 端末の expo-sqlite と同じ形で読むための包み。 */
function reader(sqlite: ReturnType<typeof createOldTestDb>["sqlite"]) {
  return { getAllSync: <T>(query: string) => sqlite.prepare(query).all() as T[] };
}

describe("更新できないDBからの退避 (SAFE05)", () => {
  it.each([3, 17, 18])("版%iのDBから、復元で読めるCSVを作れる", async (version) => {
    const { db, sqlite } = createOldTestDb(version);
    await seedTestOwner(db);
    sqlite.exec(`
      INSERT INTO restaurants (id, owner_id, name, source_type, address, created_at, updated_at)
        VALUES ('r1', '${TEST_OWNER_ID}', '退避する店', 'manual', '=数式, "引用"', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z');
    `);
    const { csv, count } = buildRescueCsv(reader(sqlite));
    expect(count).toBe(1);
    expect(checkBackupCsv(csv)).toEqual({ ok: true, unevenRows: 0 });

    const target = createTestDb();
    await seedTestOwner(target);
    const repo = createLocalSqliteRepository(target, async () => TEST_OWNER_ID);
    expect((await repo.imports.importBackup(await repo.imports.parseCsv(csv))).created).toBe(1);
    expect((await repo.restaurants.findByName("退避する店"))[0].address).toBe('=数式, "引用"');
  });

  it("店の件数を読める", async () => {
    const { db, sqlite } = createOldTestDb();
    await seedTestOwner(db);
    sqlite.exec("CREATE TABLE __drizzle_migrations (id INTEGER)");
    expect(readRescueInfo(reader(sqlite))).toEqual({ version: 0, restaurants: 0 });
  });
});
