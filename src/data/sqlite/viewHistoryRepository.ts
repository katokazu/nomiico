import { and, asc, desc, eq } from "drizzle-orm";

import type { ViewHistoryRepository } from "@/data/repository";
import type { ViewHistoryEntry } from "@/domain/models";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { restaurants, viewHistory } from "./schema";
import { toRestaurant, toRestaurantsWithTags } from "./mappers";
import { withTransaction } from "./transaction";
import { newId, nowIso } from "./util";

/** 閲覧履歴の保持上限。超過分は古い順に削除する。 */
export const VIEW_HISTORY_LIMIT = 100;

/**
 * 店舗閲覧履歴のDrizzle実装 (docs/database/schema.md `view_history`)。
 * 同じ店の再閲覧はviewed_atの更新に集約する(1店舗=最大1行)。
 */
export class SqliteViewHistoryRepository implements ViewHistoryRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async record(restaurantId: string): Promise<void> {
    // 店舗詳細を開くたびに走る。挿入と上限トリムを1コミットにまとめる。
    const ownerId = await this.ownerId();
    return withTransaction(this.db, () => this.upsertAndTrim(ownerId, restaurantId));
  }

  private async upsertAndTrim(ownerId: string, restaurantId: string): Promise<void> {
    const now = nowIso();

    const [existing] = await this.db
      .select({ id: viewHistory.id })
      .from(viewHistory)
      .where(and(eq(viewHistory.ownerId, ownerId), eq(viewHistory.restaurantId, restaurantId)));
    if (existing) {
      await this.db
        .update(viewHistory)
        .set({ viewedAt: now })
        .where(eq(viewHistory.id, existing.id));
      return;
    }

    await this.db.insert(viewHistory).values({
      id: newId(),
      ownerId,
      restaurantId,
      viewedAt: now,
    });

    // 上限超過分を古い順に削除する。
    const rows = await this.db
      .select({ id: viewHistory.id })
      .from(viewHistory)
      .where(eq(viewHistory.ownerId, ownerId))
      .orderBy(asc(viewHistory.viewedAt));
    for (const row of rows.slice(0, Math.max(0, rows.length - VIEW_HISTORY_LIMIT))) {
      await this.db.delete(viewHistory).where(eq(viewHistory.id, row.id));
    }
  }

  async listRecent(): Promise<ViewHistoryEntry[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(viewHistory)
      .innerJoin(restaurants, eq(viewHistory.restaurantId, restaurants.id))
      .where(and(eq(viewHistory.ownerId, ownerId), liveRestaurant(ownerId)))
      .orderBy(desc(viewHistory.viewedAt))
      .limit(VIEW_HISTORY_LIMIT);

    // タグ解決は一覧表示に合わせて一括で行う。
    const withTags = await toRestaurantsWithTags(
      this.db,
      rows.map((row) => row.restaurants),
    );
    const byId = new Map(withTags.map((restaurant) => [restaurant.id, restaurant]));
    return rows.map((row) => ({
      id: row.view_history.id,
      restaurant: byId.get(row.restaurants.id) ?? toRestaurant(row.restaurants, []),
      viewedAt: row.view_history.viewedAt,
    }));
  }

  async remove(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .delete(viewHistory)
      .where(and(eq(viewHistory.id, id), eq(viewHistory.ownerId, ownerId)));
  }

  async clear(): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(viewHistory).where(eq(viewHistory.ownerId, ownerId));
  }
}
