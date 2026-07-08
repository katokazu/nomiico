import { and, eq, sql } from "drizzle-orm";

import type { AreaRepository } from "@/data/repository";
import type { Area } from "@/domain/models";
import { assertWithinLimit, type ProProvider } from "@/services/entitlement/limits";

import type { db as Database } from "./client";
import { toArea } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { areas, restaurantAreas } from "./schema";
import { newId, nowIso } from "./util";

/** エリアマスタ (docs/database/schema.md `areas` / `restaurant_areas`)。 */
export class SqliteAreaRepository implements AreaRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    private readonly isPro: ProProvider = async () => false,
  ) {}

  async listAreas(): Promise<Area[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(areas).where(eq(areas.ownerId, ownerId));
    return rows.map(toArea);
  }

  async listAreasWithCounts(): Promise<(Area & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(areas).where(eq(areas.ownerId, ownerId));
    const counts = await this.db
      .select({ areaId: restaurantAreas.areaId, c: sql<number>`count(*)` })
      .from(restaurantAreas)
      .groupBy(restaurantAreas.areaId);
    const countMap = new Map(counts.map((row) => [row.areaId, Number(row.c)]));
    return rows.map((row) => ({ ...toArea(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async createArea(name: string, icon?: string, color?: string): Promise<Area> {
    const ownerId = await this.ownerId();
    // 無料上限は「ユーザー作成分」で数える(プリセット=is_system は除く)。
    const [{ c }] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(areas)
      .where(and(eq(areas.ownerId, ownerId), eq(areas.isSystem, 0)));
    await assertWithinLimit("areas", Number(c), this.isPro);
    const [row] = await this.db
      .insert(areas)
      .values({ id: newId(), ownerId, name, icon, color, createdAt: nowIso() })
      .returning();
    return toArea(row);
  }

  async updateArea(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Area> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof areas.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(areas)
      .set(values)
      .where(and(eq(areas.id, id), eq(areas.ownerId, ownerId)))
      .returning();
    return toArea(row);
  }

  async deleteArea(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(areas).where(and(eq(areas.id, id), eq(areas.ownerId, ownerId)));
  }

  async setRestaurantAreas(restaurantId: string, areaIds: string[]): Promise<void> {
    await this.db.delete(restaurantAreas).where(eq(restaurantAreas.restaurantId, restaurantId));
    if (areaIds.length === 0) return;
    await this.db
      .insert(restaurantAreas)
      .values(areaIds.map((areaId) => ({ restaurantId, areaId })));
  }
}
