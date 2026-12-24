import { and, eq, sql } from "drizzle-orm";

import type { AreaRepository } from "@/data/repository";
import type { Area } from "@/domain/models";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { toArea } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { areas, restaurantAreas, restaurants } from "./schema";
import { newId, nowIso } from "./util";

/** エリアマスタ (docs/database/schema.md `areas` / `restaurant_areas`)。 */
export class SqliteAreaRepository implements AreaRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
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
      .innerJoin(restaurants, eq(restaurantAreas.restaurantId, restaurants.id))
      .where(liveRestaurant(ownerId))
      .groupBy(restaurantAreas.areaId);
    const countMap = new Map(counts.map((row) => [row.areaId, Number(row.c)]));
    return rows.map((row) => ({ ...toArea(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async createArea(name: string, icon?: string, color?: string): Promise<Area> {
    const ownerId = await this.ownerId();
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
