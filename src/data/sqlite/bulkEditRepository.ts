import { and, eq, inArray } from "drizzle-orm";

import type { BulkEditRepository } from "@/data/repository";
import {
  BulkEditStaleError,
  sameBulkState,
  sameField,
  toBulkState,
  type BulkChange,
  type BulkField,
  type BulkState,
} from "@/domain/bulkEdit";
import { NORMAL_PIN_ID } from "@/domain/pins";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import type { SqliteRestaurantRepository } from "./restaurantRepository";
import {
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantPins,
  restaurants,
  restaurantTags,
} from "./schema";
import { nowIso } from "./util";

/** 選んだ店の一括編集 (docs/specs/follow-up/registration-and-search.md UX08)。 */
export class SqliteBulkEditRepository implements BulkEditRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly restaurantRepository: Pick<SqliteRestaurantRepository, "findByIds">,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async apply(changes: BulkChange[]): Promise<void> {
    const current = new Map(
      (await this.restaurantRepository.findByIds(changes.map(({ id }) => id))).map((item) => [
        item.id,
        toBulkState(item),
      ]),
    );
    const stale = changes.filter(({ id, before }) => {
      const state = current.get(id);
      return !state || !sameBulkState(state, before);
    });
    if (stale.length > 0) throw new BulkEditStaleError(stale.map(({ name }) => name));
    const ownerId = await this.ownerId();
    const now = nowIso();
    for (const change of changes) await this.write(change, ownerId, now);
  }

  private async write({ id, before, after }: BulkChange, ownerId: string, now: string) {
    const changed = (field: BulkField) => !sameField(before, after, field);
    if (changed("genreIds")) {
      const { gone, added } = diff(before.genreIds, after.genreIds);
      if (gone.length > 0) {
        await this.db
          .delete(restaurantGenres)
          .where(
            and(eq(restaurantGenres.restaurantId, id), inArray(restaurantGenres.genreId, gone)),
          );
      }
      if (added.length > 0) {
        await this.db
          .insert(restaurantGenres)
          .values(added.map((genreId) => ({ restaurantId: id, genreId })));
      }
    }
    if (changed("tagIds")) {
      const { gone, added } = diff(before.tagIds, after.tagIds);
      if (gone.length > 0) {
        await this.db
          .delete(restaurantTags)
          .where(and(eq(restaurantTags.restaurantId, id), inArray(restaurantTags.tagId, gone)));
      }
      if (added.length > 0) {
        await this.db
          .insert(restaurantTags)
          .values(added.map((tagId) => ({ restaurantId: id, tagId })));
      }
    }
    if (changed("areaIds")) {
      const { gone, added } = diff(before.areaIds, after.areaIds);
      if (gone.length > 0) {
        await this.db
          .delete(restaurantAreas)
          .where(and(eq(restaurantAreas.restaurantId, id), inArray(restaurantAreas.areaId, gone)));
      }
      if (added.length > 0) {
        await this.db
          .insert(restaurantAreas)
          .values(added.map((areaId) => ({ restaurantId: id, areaId })));
      }
    }
    if (changed("listIds")) {
      const { gone, added } = diff(before.listIds, after.listIds);
      if (gone.length > 0) {
        await this.db
          .delete(restaurantLists)
          .where(and(eq(restaurantLists.restaurantId, id), inArray(restaurantLists.listId, gone)));
      }
      if (added.length > 0) {
        await this.db
          .insert(restaurantLists)
          .values(added.map((listId) => ({ restaurantId: id, listId, addedAt: now })));
      }
    }
    if (changed("pins")) await this.writePins(id, before, after);

    // ピンとリストの出し入れは、これまでどおり店の更新日時を動かさない。
    const content = (
      ["genreIds", "tagIds", "areaIds", "priceRange", "desireLevel", "visited"] as const
    ).some(changed);
    const normal = after.pins.find(({ pinId }) => pinId === NORMAL_PIN_ID);
    const values: Partial<typeof restaurants.$inferInsert> = {
      ...(content && { updatedAt: now }),
      ...(changed("priceRange") && { priceRange: after.priceRange }),
      ...(changed("desireLevel") && { desireLevel: after.desireLevel }),
      // 訪問の記録・回数・最終訪問日には触れない。
      ...(changed("visited") && { visited: after.visited ? 1 : 0 }),
      ...(changed("pins") && {
        pinsChangedAt: now,
        pinnedAt: normal?.pinnedAt ?? null,
        pinReleaseKind: normal?.release.kind ?? null,
        pinExpiresAt: normal?.release.expiresAt ?? null,
      }),
    };
    if (Object.keys(values).length > 0) {
      await this.db
        .update(restaurants)
        .set(values)
        .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
    }
  }

  private async writePins(restaurantId: string, before: BulkState, after: BulkState) {
    const colored = after.pins.filter(({ pinId }) => pinId !== NORMAL_PIN_ID);
    const gone = before.pins
      .map(({ pinId }) => pinId)
      .filter((pinId) => pinId !== NORMAL_PIN_ID && !colored.some((pin) => pin.pinId === pinId));
    if (gone.length > 0) {
      await this.db
        .delete(restaurantPins)
        .where(
          and(
            eq(restaurantPins.restaurantId, restaurantId),
            inArray(restaurantPins.pinTypeId, gone),
          ),
        );
    }
    for (const { pinId, pinnedAt, release } of colored) {
      const values = {
        pinnedAt,
        releaseKind: release.kind as string,
        expiresAt: release.expiresAt ?? null,
      };
      // 期限の切れた行が残っていることがあるので、上書きする。
      await this.db
        .insert(restaurantPins)
        .values({ restaurantId, pinTypeId: pinId, ...values })
        .onConflictDoUpdate({
          target: [restaurantPins.restaurantId, restaurantPins.pinTypeId],
          set: values,
        });
    }
  }
}

function diff(before: string[], after: string[]): { gone: string[]; added: string[] } {
  return {
    gone: before.filter((id) => !after.includes(id)),
    added: after.filter((id) => !before.includes(id)),
  };
}
