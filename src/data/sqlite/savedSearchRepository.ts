import { and, asc, desc, eq } from "drizzle-orm";

import type { SavedSearchRepository } from "@/data/repository";
import type { RestaurantSearchCriteria, SavedSearch } from "@/domain/models";
import { criteriaKey, isEmptyCriteria, normalizeCriteria } from "@/domain/searchCriteria";

import type { db as Database } from "./client";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { savedSearches } from "./schema";
import { newId, nowIso } from "./util";

/** 履歴の保持上限。超過分は古い順に削除する (docs/specs/search-tab.md #検索履歴)。 */
export const SEARCH_HISTORY_LIMIT = 10;

/**
 * 探すタブの検索履歴/お気に入り条件のDrizzle実装 (docs/database/schema.md `saved_searches`)。
 */
export class SqliteSavedSearchRepository implements SavedSearchRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listHistory(): Promise<SavedSearch[]> {
    return this.listByKind("history");
  }

  async addHistory(criteria: RestaurantSearchCriteria): Promise<void> {
    if (isEmptyCriteria(criteria)) {
      return;
    }
    const ownerId = await this.ownerId();
    const key = criteriaKey(criteria);
    const now = nowIso();

    const [existing] = await this.db
      .select()
      .from(savedSearches)
      .where(
        and(
          eq(savedSearches.ownerId, ownerId),
          eq(savedSearches.kind, "history"),
          eq(savedSearches.criteriaKey, key),
        ),
      );
    if (existing) {
      await this.db
        .update(savedSearches)
        .set({ updatedAt: now })
        .where(eq(savedSearches.id, existing.id));
      return;
    }

    await this.db.insert(savedSearches).values({
      id: newId(),
      ownerId,
      kind: "history",
      criteria: JSON.stringify(normalizeCriteria(criteria)),
      criteriaKey: key,
      createdAt: now,
      updatedAt: now,
    });

    // 上限超過分を古い順に削除する。
    const rows = await this.db
      .select({ id: savedSearches.id })
      .from(savedSearches)
      .where(and(eq(savedSearches.ownerId, ownerId), eq(savedSearches.kind, "history")))
      .orderBy(asc(savedSearches.updatedAt));
    for (const row of rows.slice(0, Math.max(0, rows.length - SEARCH_HISTORY_LIMIT))) {
      await this.db.delete(savedSearches).where(eq(savedSearches.id, row.id));
    }
  }

  async listFavorites(): Promise<SavedSearch[]> {
    return this.listByKind("favorite");
  }

  async addFavorite(name: string, criteria: RestaurantSearchCriteria): Promise<SavedSearch> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const [row] = await this.db
      .insert(savedSearches)
      .values({
        id: newId(),
        ownerId,
        kind: "favorite",
        name: name.trim() || "お気に入り条件",
        criteria: JSON.stringify(normalizeCriteria(criteria)),
        criteriaKey: criteriaKey(criteria),
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return toSavedSearch(row);
  }

  async deleteFavorite(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .delete(savedSearches)
      .where(and(eq(savedSearches.id, id), eq(savedSearches.ownerId, ownerId)));
  }

  private async listByKind(kind: SavedSearch["kind"]): Promise<SavedSearch[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(savedSearches)
      .where(and(eq(savedSearches.ownerId, ownerId), eq(savedSearches.kind, kind)))
      .orderBy(desc(savedSearches.updatedAt))
      .limit(kind === "history" ? SEARCH_HISTORY_LIMIT : 100);
    return rows.map(toSavedSearch);
  }
}

function toSavedSearch(row: typeof savedSearches.$inferSelect): SavedSearch {
  return {
    id: row.id,
    kind: row.kind as SavedSearch["kind"],
    name: row.name ?? undefined,
    criteria: JSON.parse(row.criteria) as RestaurantSearchCriteria,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
