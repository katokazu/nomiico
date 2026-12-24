import { and, count, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";

import { TRASH_RETENTION_DAYS } from "@/config/trash";
import type { TrashRepository } from "@/data/repository";
import type { TrashedRestaurant, TrashedVisit } from "@/domain/models";

import type { db as Database } from "./client";
import { toRestaurantsWithTags, toVisit } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { decisionSessions, restaurants, visits } from "./schema";
import { newId } from "./util";
import { syncVisitAggregates, unrecordedVisits } from "./visitAggregates";

/**
 * 店舗と訪問記録のゴミ箱 (docs/specs/follow-up/data-protection.md SAFE01、docs/adr/follow-up/0002-trash-and-restore.md)。
 * 行は消さずに deleted_at を立て、通常の読み出し(conditions.ts)から外す。
 * どのメソッドも複数文になるので、呼び出し側で transaction に包む。
 */
export class SqliteTrashRepository implements TrashRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private stamp() {
    const now = this.now();
    const until = new Date(now);
    until.setDate(until.getDate() + TRASH_RETENTION_DAYS);
    return {
      deletedAt: now.toISOString(),
      deletionId: newId(),
      restoreUntil: until.toISOString(),
    };
  }

  async countVisits(restaurantIds: string[]): Promise<number> {
    if (restaurantIds.length === 0) return 0;
    const [row] = await this.db
      .select({ value: count() })
      .from(visits)
      .where(
        and(
          eq(visits.ownerId, await this.ownerId()),
          inArray(visits.restaurantId, restaurantIds),
          isNull(visits.deletedAt),
        ),
      );
    return row.value;
  }

  async trashRestaurants(ids: string[]): Promise<string> {
    const ownerId = await this.ownerId();
    const stamp = this.stamp();
    for (const id of new Set(ids)) {
      const [row] = await this.db
        .update(restaurants)
        .set(stamp)
        .where(
          and(
            eq(restaurants.id, id),
            eq(restaurants.ownerId, ownerId),
            isNull(restaurants.deletedAt),
          ),
        )
        .returning({ id: restaurants.id });
      if (!row) continue;
      // 先に単独で消した記録は、元の削除のまとまりのまま残す。
      await this.db
        .update(visits)
        .set(stamp)
        .where(
          and(eq(visits.restaurantId, id), eq(visits.ownerId, ownerId), isNull(visits.deletedAt)),
        );
    }
    return stamp.deletionId;
  }

  async trashVisits(ids: string[]): Promise<string> {
    const ownerId = await this.ownerId();
    const stamp = this.stamp();
    for (const id of new Set(ids)) {
      const [target] = await this.db
        .select()
        .from(visits)
        .where(and(eq(visits.id, id), eq(visits.ownerId, ownerId), isNull(visits.deletedAt)));
      if (!target) continue;
      const unrecorded = await unrecordedVisits(this.db, target.restaurantId);
      await this.db.update(visits).set(stamp).where(eq(visits.id, id));
      await syncVisitAggregates(this.db, ownerId, target.restaurantId, {
        unrecorded,
        removedVisitedAt: target.visitedAt,
      });
    }
    return stamp.deletionId;
  }

  async list(): Promise<{ restaurants: TrashedRestaurant[]; visits: TrashedVisit[] }> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), isNotNull(restaurants.deletedAt)))
      .orderBy(desc(restaurants.deletedAt), restaurants.id);
    const visitRows = await this.db
      .select({
        visit: visits,
        name: restaurants.name,
        parentDeletedAt: restaurants.deletedAt,
        parentDeletionId: restaurants.deletionId,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(and(eq(visits.ownerId, ownerId), isNotNull(visits.deletedAt)))
      .orderBy(desc(visits.deletedAt), visits.id);

    const together = new Map<string, number>();
    const separate: TrashedVisit[] = [];
    for (const { visit, name, parentDeletedAt, parentDeletionId } of visitRows) {
      if (parentDeletedAt && visit.deletionId === parentDeletionId) {
        together.set(visit.restaurantId, (together.get(visit.restaurantId) ?? 0) + 1);
        continue;
      }
      separate.push({
        visit: toVisit(visit),
        restaurantName: name,
        restaurantDeleted: !!parentDeletedAt,
        deletedAt: visit.deletedAt!,
        restoreUntil: visit.restoreUntil!,
      });
    }
    const mapped = await toRestaurantsWithTags(this.db, rows);
    return {
      restaurants: mapped.map((restaurant, index) => ({
        restaurant,
        visitCount: together.get(restaurant.id) ?? 0,
        deletedAt: rows[index].deletedAt!,
        restoreUntil: rows[index].restoreUntil!,
      })),
      visits: separate,
    };
  }

  async restoreRestaurants(ids: string[]): Promise<number> {
    const ownerId = await this.ownerId();
    let restored = 0;
    for (const id of new Set(ids)) {
      const [row] = await this.db
        .select({ deletionId: restaurants.deletionId })
        .from(restaurants)
        .where(
          and(
            eq(restaurants.id, id),
            eq(restaurants.ownerId, ownerId),
            isNotNull(restaurants.deletedAt),
          ),
        );
      if (!row?.deletionId) continue;
      await this.db.update(restaurants).set(CLEARED).where(eq(restaurants.id, id));
      await this.db
        .update(visits)
        .set(CLEARED)
        .where(
          and(
            eq(visits.restaurantId, id),
            eq(visits.ownerId, ownerId),
            eq(visits.deletionId, row.deletionId),
          ),
        );
      restored += 1;
    }
    return restored;
  }

  async restoreVisits(ids: string[]): Promise<number> {
    const ownerId = await this.ownerId();
    let restored = 0;
    for (const id of new Set(ids)) {
      const [target] = await this.db
        .select({ restaurantId: visits.restaurantId })
        .from(visits)
        .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
        .where(
          and(
            eq(visits.id, id),
            eq(visits.ownerId, ownerId),
            isNotNull(visits.deletedAt),
            // 店がゴミ箱にある間は、記録だけを戻さない。
            isNull(restaurants.deletedAt),
          ),
        );
      if (!target) continue;
      const unrecorded = await unrecordedVisits(this.db, target.restaurantId);
      await this.db.update(visits).set(CLEARED).where(eq(visits.id, id));
      await syncVisitAggregates(this.db, ownerId, target.restaurantId, { unrecorded });
      restored += 1;
    }
    return restored;
  }

  async restoreDeletion(deletionId: string): Promise<number> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), eq(restaurants.deletionId, deletionId)));
    const restored = await this.restoreRestaurants(rows.map((row) => row.id));
    const visitRows = await this.db
      .select({ id: visits.id })
      .from(visits)
      .where(and(eq(visits.ownerId, ownerId), eq(visits.deletionId, deletionId)));
    return restored + (await this.restoreVisits(visitRows.map((row) => row.id)));
  }

  async purgeRestaurants(ids: string[]): Promise<number> {
    const ownerId = await this.ownerId();
    let purged = 0;
    for (const id of new Set(ids)) {
      const target = and(
        eq(restaurants.id, id),
        eq(restaurants.ownerId, ownerId),
        isNotNull(restaurants.deletedAt),
      );
      const [row] = await this.db.select({ id: restaurants.id }).from(restaurants).where(target);
      if (!row) continue;
      // 決定した事実だけを残し、どの店だったかは履歴から消す。
      await this.db
        .update(decisionSessions)
        .set({ decidedRestaurantId: null })
        .where(eq(decisionSessions.decidedRestaurantId, id));
      await this.db.delete(restaurants).where(target);
      purged += 1;
    }
    return purged;
  }

  async purgeVisits(ids: string[]): Promise<number> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return 0;
    const rows = await this.db
      .delete(visits)
      .where(
        and(
          inArray(visits.id, unique),
          eq(visits.ownerId, await this.ownerId()),
          isNotNull(visits.deletedAt),
        ),
      )
      .returning({ id: visits.id });
    return rows.length;
  }

  async purgeExpired(): Promise<{ restaurants: number; visits: number }> {
    const ownerId = await this.ownerId();
    const now = this.now().toISOString();
    // 店を先に消す。一緒に消した記録は店の削除に従って消える。
    const expired = await this.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(
        and(
          eq(restaurants.ownerId, ownerId),
          isNotNull(restaurants.deletedAt),
          lte(restaurants.restoreUntil, now),
        ),
      );
    const purged = await this.purgeRestaurants(expired.map((row) => row.id));
    const expiredVisits = await this.db
      .select({ id: visits.id })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(
        and(
          eq(visits.ownerId, ownerId),
          isNotNull(visits.deletedAt),
          lte(visits.restoreUntil, now),
          isNull(restaurants.deletedAt),
        ),
      );
    return {
      restaurants: purged,
      visits: await this.purgeVisits(expiredVisits.map((row) => row.id)),
    };
  }
}

const CLEARED = { deletedAt: null, deletionId: null, restoreUntil: null };
