import { and, eq } from "drizzle-orm";

import { buildSearchText, normalizeSearchText } from "@/domain/searchText";

import type { db as Database } from "./client";
import { restaurants } from "./schema";
import { withTransaction } from "./transaction";

/**
 * 保存済みの店の検索用カラムを、いまの正規化規則で作り直す。
 * かな統一・空白除去はSQLだけでは書けないため、マイグレーションではなく起動時に一度だけ行う
 * (user_settings.preferences の searchKeyVersion で判定、bootstrap.ts)。
 */
export async function rebuildSearchKeys(db: typeof Database, ownerId: string): Promise<void> {
  await withTransaction(db, async () => {
    const rows = await db
      .select({
        id: restaurants.id,
        name: restaurants.name,
        address: restaurants.address,
        memo: restaurants.memo,
        searchName: restaurants.searchName,
        searchText: restaurants.searchText,
      })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    for (const row of rows) {
      const searchName = normalizeSearchText(row.name);
      const searchText = buildSearchText(row);
      if (searchName === row.searchName && searchText === row.searchText) continue;
      await db
        .update(restaurants)
        .set({ searchName, searchText })
        .where(and(eq(restaurants.id, row.id), eq(restaurants.ownerId, ownerId)));
    }
  });
}
