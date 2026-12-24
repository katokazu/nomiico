import * as SecureStore from "expo-secure-store";

import { asc } from "drizzle-orm";

import type { db as Database } from "./client";
import { appUser, userSettings } from "./schema";
import { newId, nowIso } from "./util";

/**
 * 端末ローカル匿名ユーザー (docs/adr/0003-anonymous-auth-upgrade.md)。
 * 初回解決時にowner_idを生成しexpo-secure-storeへ保存、app_user/user_settingsの
 * 既定行を作成する。以降はプロセス内でキャッシュする。
 *
 * SecureStore は OS バックアップ/機種変更で引き継がれない（Android は鍵ストアが端末固有のため
 * 除外される）。DB だけが復元された場合に新しい owner_id を作ると既存データが見えなくなるので、
 * SecureStore が空なら DB に残っている app_user を引き継ぐ。
 *
 * 全Repositoryは呼出側が暗黙に持つ現在のownerとしてこれを既定値に使う
 * (docs/api/api-design.md)。テストではownerIdProviderを差し替えて
 * expo-secure-store/expo-sqliteに依存せず検証する。
 */

const OWNER_ID_KEY = "nomiico.owner_id";

let cachedOwnerId: Promise<string> | null = null;

export type OwnerIdProvider = () => Promise<string>;

export function getOwnerId(): Promise<string> {
  if (!cachedOwnerId) {
    // 失敗を覚えたままにすると、再試行しても開けない。
    cachedOwnerId = resolveOwnerId().catch((error: unknown) => {
      cachedOwnerId = null;
      throw error;
    });
  }
  return cachedOwnerId;
}

async function resolveOwnerId(): Promise<string> {
  let ownerId = await SecureStore.getItemAsync(OWNER_ID_KEY);
  if (!ownerId) {
    const { db } = await import("./client");
    ownerId = (await findExistingOwnerId(db)) ?? newId();
    await SecureStore.setItemAsync(OWNER_ID_KEY, ownerId);
  }
  await ensureOwnerRows(ownerId);
  return ownerId;
}

async function ensureOwnerRows(ownerId: string): Promise<void> {
  // client(expo-sqlite)への依存は実際に解決するときだけ読み込む。
  // repositoryはこのモジュールをimportするだけでexpo-sqliteを起動してしまわないようにする
  // (テストではgetOwnerIdを呼ばずownerIdProviderを差し替えるため)。
  const { db } = await import("./client");
  const now = nowIso();
  await db.insert(appUser).values({ id: ownerId, createdAt: now }).onConflictDoNothing();
  await db
    .insert(userSettings)
    .values({ ownerId, updatedAt: now })
    .onConflictDoNothing();
}

/**
 * DB に既にある owner（バックアップから復元された app_user）を返す。無ければ undefined。
 * 端末ローカル単一ユーザーなので通常は1行。複数あれば最初に作られたものを採る。
 */
export async function findExistingOwnerId(
  database: typeof Database,
): Promise<string | undefined> {
  const rows = await database
    .select({ id: appUser.id })
    .from(appUser)
    .orderBy(asc(appUser.createdAt))
    .limit(1);
  return rows[0]?.id;
}
