import { drizzle } from "drizzle-orm/expo-sqlite";
import { openDatabaseSync } from "expo-sqlite";

import * as schema from "./schema";

/**
 * 端末ローカルSQLite接続 (docs/architecture/overview.md #Layers)。
 * アプリ全体で単一インスタンスを共有する。
 */
export const sqliteDatabase = openDatabaseSync("nomiico.db");
// WALジャーナル。既定のロールバックジャーナルは書き込みのたびにジャーナルファイルの
// 生成→fsync→削除が走るため、保存・振り分け・まとめて削除の体感に直接効く。
// 単一アプリからの単一接続なので、WALの制約(ネットワークFS不可)には当たらない。
sqliteDatabase.execSync("PRAGMA journal_mode = WAL;");
// WAL下のNORMALはアプリのクラッシュでは壊れず、OS/電源断でのみ直近コミットを失う。
// ローカルキャッシュ的なデータの性質(復元はバックアップで担保)に対して妥当な交換。
sqliteDatabase.execSync("PRAGMA synchronous = NORMAL;");
// CASCADE削除・FK制約を有効化する(SQLiteは既定でFK制約を無視するため)。
sqliteDatabase.execSync("PRAGMA foreign_keys = ON;");

export const db = drizzle(sqliteDatabase, { schema });
