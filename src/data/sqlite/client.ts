import { drizzle } from "drizzle-orm/expo-sqlite";
import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";

import * as schema from "./schema";

/**
 * 端末ローカルSQLite接続 (docs/architecture/overview.md #Layers)。
 * アプリ全体で単一インスタンスを共有する。
 */
export const DATABASE_NAME = "nomiico.db";

let connection: SQLiteDatabase | null = null;

/**
 * 接続を開く。最初に使うときに開くので、ファイルが壊れていてもアプリの読み込み自体は止まらず、
 * 復旧画面(docs/specs/follow-up/data-protection.md SAFE05)を出せる。失敗したら次の呼び出しでやり直す。
 */
export function openDatabase(): SQLiteDatabase {
  if (connection) return connection;
  const opened = openDatabaseSync(DATABASE_NAME);
  try {
    // WALジャーナル。既定のロールバックジャーナルは書き込みのたびにジャーナルファイルの
    // 生成→fsync→削除が走るため、保存・振り分け・まとめて削除の体感に直接効く。
    // 単一アプリからの単一接続なので、WALの制約(ネットワークFS不可)には当たらない。
    opened.execSync("PRAGMA journal_mode = WAL;");
    // WAL下のNORMALはアプリのクラッシュでは壊れず、OS/電源断でのみ直近コミットを失う。
    // ローカルキャッシュ的なデータの性質(復元はバックアップで担保)に対して妥当な交換。
    opened.execSync("PRAGMA synchronous = NORMAL;");
    // CASCADE削除・FK制約を有効化する(SQLiteは既定でFK制約を無視するため)。
    opened.execSync("PRAGMA foreign_keys = ON;");
  } catch (error) {
    opened.closeSync();
    throw error;
  }
  connection = opened;
  return opened;
}

const lazyClient = new Proxy({} as SQLiteDatabase, {
  get(_target, property) {
    const client = openDatabase();
    const value: unknown = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export const db = drizzle(lazyClient, { schema });
