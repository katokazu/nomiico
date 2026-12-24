import { migrate } from "drizzle-orm/expo-sqlite/migrator";
import { drizzle } from "drizzle-orm/better-sqlite3";
import BetterSqlite3 from "better-sqlite3";

import migrations from "./migrations/migrations";
import { TEST_OWNER_ID } from "./testDb";

/** 更新の途中で失敗しても、更新前のデータと版が残ること (SAFE05)。端末と同じ更新処理を使う。 */
type Config = Parameters<typeof migrate>[1];
const all = migrations as unknown as Config;

function open() {
  const sqlite = new BetterSqlite3(":memory:");
  sqlite.pragma("foreign_keys = ON");
  return { sqlite, db: drizzle(sqlite) as unknown as Parameters<typeof migrate>[0] };
}

function upTo(idx: number): Config {
  return {
    ...all,
    journal: { ...all.journal, entries: all.journal.entries.filter((entry) => entry.idx <= idx) },
  };
}

describe("DBの更新の失敗 (SAFE05)", () => {
  it("途中で失敗すると更新前のまま残り、もう一度行うと最後まで進む", async () => {
    const { sqlite, db } = open();
    await migrate(db, upTo(17));
    sqlite.exec(`
      INSERT INTO app_user (id, created_at) VALUES ('${TEST_OWNER_ID}', '2025-01-01T00:00:00.000Z');
      INSERT INTO restaurants (id, owner_id, name, source_type, thumbnail_url, created_at, updated_at)
        VALUES ('r1', '${TEST_OWNER_ID}', '残る店', 'manual', 'images/a.jpg', '2025-01-01', '2025-01-01');
    `);
    const version = () =>
      (sqlite.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get() as { n: number }).n;
    const columns = () => sqlite.prepare("PRAGMA table_info(restaurants)").all().length;
    const [oldVersion, oldColumns] = [version(), columns()];

    const last = all.journal.entries.at(-1)!;
    const key = `m${String(last.idx).padStart(4, "0")}`;
    const broken: Config = {
      ...all,
      migrations: {
        ...all.migrations,
        [key]: `${all.migrations[key]}\n--> statement-breakpoint\nINSERT INTO no_such_table VALUES (1);`,
      },
    };
    await expect(migrate(db, broken)).rejects.toBeTruthy();
    expect(version()).toBe(oldVersion);
    expect(columns()).toBe(oldColumns);
    expect(sqlite.prepare("SELECT owner_id, thumbnail_url FROM restaurants").get()).toEqual({
      owner_id: TEST_OWNER_ID,
      thumbnail_url: "images/a.jpg",
    });

    await migrate(db, all);
    expect(version()).toBe(all.journal.entries.length);
    expect(columns()).toBeGreaterThan(oldColumns);
    expect(sqlite.prepare("SELECT name FROM restaurants").get()).toEqual({ name: "残る店" });
  });

  it("更新の日時が必ず前より新しい(新しくないと端末で適用されない)", () => {
    const times = all.journal.entries.map((entry) => entry.when);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(new Set(times).size).toBe(times.length);
    expect(Object.keys(all.migrations)).toHaveLength(times.length);
  });
});
