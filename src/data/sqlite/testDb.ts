import BetterSqlite3 from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";

import * as schema from "./schema";
import type { db as Database } from "./client";

/**
 * Repository結合テスト用のインメモリSQLite (docs/testing/strategy.md #レイヤー別方針)。
 * expo-sqliteはJest上で動かないため、同じDrizzleスキーマをbetter-sqlite3へ適用する。
 * マイグレーションSQLは生成済みファイルをそのまま再生し、スキーマの乖離を防ぐ。
 */
export function createTestDb(): typeof Database {
  return createOldTestDb().db;
}

/**
 * 指定した版まで適用した旧DBと、残りを適用する関数。旧版からの移行の試験に使う。
 * 省略時は最新まで適用する。
 */
export function createOldTestDb(lastMigration = Infinity): {
  db: typeof Database;
  sqlite: BetterSqlite3.Database;
  upgrade: () => void;
} {
  const sqlite = new BetterSqlite3(":memory:");
  sqlite.pragma("foreign_keys = ON");
  applyMigrations(sqlite, 0, lastMigration);
  return {
    db: drizzle(sqlite, { schema }) as unknown as typeof Database,
    sqlite,
    upgrade: () => applyMigrations(sqlite, lastMigration + 1, Infinity),
  };
}

function applyMigrations(sqlite: BetterSqlite3.Database, from: number, to: number): void {
  const migrationDir = path.join(__dirname, "migrations");
  const migrationFiles = fs
    .readdirSync(migrationDir)
    .filter((fileName) => /^\d{4}_.+\.sql$/.test(fileName))
    .filter((fileName) => Number(fileName.slice(0, 4)) >= from && Number(fileName.slice(0, 4)) <= to)
    .sort();
  for (const fileName of migrationFiles) {
    const migrationSql = fs.readFileSync(path.join(migrationDir, fileName), "utf-8");
    for (const statement of migrationSql.split("--> statement-breakpoint")) {
      const trimmed = statement.trim();
      if (trimmed) {
        sqlite.exec(trimmed);
      }
    }
  }
}

export const TEST_OWNER_ID = "test-owner";

/** restaurants等のFK(owner_id → app_user.id)を満たすためのテスト用ownerシード。 */
export async function seedTestOwner(
  db: typeof Database,
  ownerId: string = TEST_OWNER_ID,
): Promise<void> {
  await db.insert(schema.appUser).values({ id: ownerId, createdAt: new Date().toISOString() });
}

/**
 * SQLite の制約違反(UNIQUE など)で失敗したことを確かめる。
 *
 * `rejects.toThrow()` は使わない。better-sqlite3 はネイティブモジュールで、Jest の同じワーカーで
 * 2 つ目以降に動くテストファイルでは、投げる SqliteError が別のコンテキストの Error を継承する。
 * そのため `instanceof Error` が偽になり、toThrow が「投げていない」と判定して、実行順によって
 * テストが落ちたり通ったりしていた。エラーコードで判定すれば実行順に左右されない。
 */
export async function expectConstraintError(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    code: expect.stringMatching(/^SQLITE_CONSTRAINT/),
  });
}
