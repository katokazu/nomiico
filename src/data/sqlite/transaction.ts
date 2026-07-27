import { sql } from "drizzle-orm";

import type { db as Database } from "./client";

/**
 * 複数ステートメントを1コミットにまとめるヘルパ。
 *
 * SQLiteは明示的なトランザクションが無いと1文ごとに暗黙コミット(＝WALへのfsync)する。
 * 店舗保存のようにINSERT/UPDATEが十数回連なる操作では、そのコミット回数がそのまま
 * 待ち時間になるため、意味的にひとまとまりの書き込みはここで囲む。
 *
 * DrizzleのSQLiteドライバが持つ `db.transaction` は同期コールバック前提で、
 * 非同期タスクを渡すと本体の完了前にCOMMITしてしまう。そのため BEGIN/COMMIT を
 * 直接発行する。expo-sqlite / better-sqlite3(テスト) の双方で同じ経路を通る。
 *
 * 注意: ネストは不可。`withTransaction` の中から `withTransaction` を使う実装を作らないこと
 * (SQLiteはネストしたBEGINを拒否する)。同時に走る呼び出しはDBごとに直列化する。
 */

/** DBインスタンスごとの直列化キュー。BEGINの入れ子と取り違えを防ぐ。 */
const queues = new WeakMap<object, Promise<unknown>>();

export async function withTransaction<T>(
  db: typeof Database,
  task: () => Promise<T>,
): Promise<T> {
  const previous = queues.get(db) ?? Promise.resolve();

  const run = previous.then(async () => {
    await db.run(sql`BEGIN`);
    try {
      const result = await task();
      await db.run(sql`COMMIT`);
      return result;
    } catch (error) {
      try {
        await db.run(sql`ROLLBACK`);
      } catch {
        // ROLLBACK自体の失敗(既にトランザクションが閉じている等)で
        // 本来のエラーを覆い隠さない。元のエラーをそのまま投げる。
      }
      throw error;
    }
  });

  // 失敗しても後続をブロックしないよう、キューには解決済みの形で繋ぐ。
  queues.set(db, run.catch(() => {}));
  return run;
}
