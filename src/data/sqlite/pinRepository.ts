import { and, asc, eq, gt, sql } from "drizzle-orm";

import type { PinRepository } from "@/data/repository";
import {
  isPinActive,
  isReleasedByVisit,
  NORMAL_PIN_ID,
  type PinChange,
  type PinColor,
  type PinRelease,
  type PinReleaseKind,
  type PinType,
} from "@/domain/pins";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { toPinType } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { pinTypes, restaurantPins, restaurants } from "./schema";
import { newId, nowIso } from "./util";

/** 記録で外れたピン。visits.released_pins に JSON で残す。 */
interface ReleasedPins {
  /** 外した時刻。店の pins_changed_at と同じなら、そのあと本人は変えていない。 */
  at: string;
  pins: { pinId: string; pinnedAt: string }[];
}

/** 色付きピンの種類と、店への付け外し (docs/adr/follow-up/0001-pin-and-rule-scope.md)。 */
export class SqlitePinRepository implements PinRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listTypes(): Promise<PinType[]> {
    const rows = await this.db
      .select()
      .from(pinTypes)
      .where(eq(pinTypes.ownerId, await this.ownerId()))
      .orderBy(asc(pinTypes.sortOrder), asc(pinTypes.createdAt), asc(pinTypes.id));
    return rows.map(toPinType);
  }

  async createType(input: { name: string; color: PinColor; icon: string }): Promise<PinType> {
    const ownerId = await this.ownerId();
    const name = requireName(input.name);
    const [last] = await this.db
      .select({ value: sql<number | null>`max(${pinTypes.sortOrder})` })
      .from(pinTypes)
      .where(eq(pinTypes.ownerId, ownerId));
    const [row] = await this.db
      .insert(pinTypes)
      .values({
        id: newId(),
        ownerId,
        name,
        color: input.color,
        icon: input.icon,
        sortOrder: (last?.value ?? -1) + 1,
        createdAt: nowIso(),
      })
      .returning();
    return toPinType(row);
  }

  async updateType(
    id: string,
    patch: Partial<Pick<PinType, "name" | "color" | "icon">>,
  ): Promise<void> {
    await this.db
      .update(pinTypes)
      .set({ ...patch, ...(patch.name !== undefined && { name: requireName(patch.name) }) })
      .where(and(eq(pinTypes.id, id), eq(pinTypes.ownerId, await this.ownerId())));
  }

  async reorderTypes(ids: string[]): Promise<void> {
    const ownerId = await this.ownerId();
    for (const [sortOrder, id] of ids.entries()) {
      await this.db
        .update(pinTypes)
        .set({ sortOrder })
        .where(and(eq(pinTypes.id, id), eq(pinTypes.ownerId, ownerId)));
    }
  }

  async deleteType(id: string): Promise<void> {
    await this.db
      .delete(pinTypes)
      .where(and(eq(pinTypes.id, id), eq(pinTypes.ownerId, await this.ownerId())));
  }

  async countUsage(id: string): Promise<number> {
    const [row] = await this.db
      .select({ value: sql<number>`count(*)` })
      .from(restaurantPins)
      .innerJoin(restaurants, eq(restaurantPins.restaurantId, restaurants.id))
      .where(and(eq(restaurantPins.pinTypeId, id), liveRestaurant(await this.ownerId())));
    return Number(row?.value ?? 0);
  }

  async nextExpiry(): Promise<string | null> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const [normal] = await this.db
      .select({ at: sql<string | null>`min(${restaurants.pinExpiresAt})` })
      .from(restaurants)
      .where(and(liveRestaurant(ownerId), gt(restaurants.pinExpiresAt, now)));
    const [colored] = await this.db
      .select({ at: sql<string | null>`min(${restaurantPins.expiresAt})` })
      .from(restaurantPins)
      .innerJoin(restaurants, eq(restaurantPins.restaurantId, restaurants.id))
      .where(and(liveRestaurant(ownerId), gt(restaurantPins.expiresAt, now)));
    return [normal?.at, colored?.at].filter((at): at is string => !!at).sort()[0] ?? null;
  }

  async setPins(restaurantId: string, changes: PinChange[]): Promise<void> {
    if (changes.length === 0) return;
    const ownerId = await this.ownerId();
    const now = nowIso();
    const [target] = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, restaurantId), liveRestaurant(ownerId)));
    if (!target) throw new Error(`restaurant not found: ${restaurantId}`);
    const owned = new Set((await this.listTypes()).map((type) => type.id));

    for (const change of changes) {
      if (change.pinId === NORMAL_PIN_ID) {
        await this.db
          .update(restaurants)
          .set(nextNormalPin(target, change, now))
          .where(eq(restaurants.id, restaurantId));
        continue;
      }
      if (!owned.has(change.pinId)) throw new Error(`pin type not found: ${change.pinId}`);
      await this.setColorPin(restaurantId, change, now);
    }
    await this.db
      .update(restaurants)
      .set({ pinsChangedAt: now })
      .where(eq(restaurants.id, restaurantId));
  }

  private async setColorPin(restaurantId: string, change: PinChange, now: string): Promise<void> {
    const key = and(
      eq(restaurantPins.restaurantId, restaurantId),
      eq(restaurantPins.pinTypeId, change.pinId),
    );
    const [current] = await this.db.select().from(restaurantPins).where(key);
    if (!change.pinned) {
      await this.db.delete(restaurantPins).where(key);
      return;
    }
    // 付いているピンへの再送では、並び順の基準になる日時を動かさない。
    if (current && isPinActive(current.expiresAt, now)) {
      if (change.release) {
        await this.db.update(restaurantPins).set(releaseColumns(change.release)).where(key);
      }
      return;
    }
    const values = { pinnedAt: now, ...releaseColumns(change.release ?? { kind: "manual" }) };
    await this.db
      .insert(restaurantPins)
      .values({ restaurantId, pinTypeId: change.pinId, ...values })
      .onConflictDoUpdate({
        target: [restaurantPins.restaurantId, restaurantPins.pinTypeId],
        set: values,
      });
  }
}

function requireName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new Error("ピンの名前を入力してください");
  return name;
}

function releaseColumns(release: PinRelease) {
  return { releaseKind: release.kind as string, expiresAt: release.expiresAt ?? null };
}

function nextNormalPin(
  current: Pick<typeof restaurants.$inferSelect, "pinnedAt" | "pinExpiresAt">,
  change: PinChange,
  now: string,
): Partial<typeof restaurants.$inferInsert> {
  if (!change.pinned) return { pinnedAt: null, pinReleaseKind: null, pinExpiresAt: null };
  const active = current.pinnedAt && isPinActive(current.pinExpiresAt, now);
  const release = change.release ?? (active ? undefined : { kind: "manual" as const });
  return {
    pinnedAt: active ? current.pinnedAt : now,
    ...(release && { pinReleaseKind: release.kind, pinExpiresAt: release.expiresAt ?? null }),
  };
}

/**
 * 新しい訪問を記録したとき、「訪問したら」のピンを外す (PIN04)。
 * 過去の記録の編集・復元・訪問済みの切り替えでは呼ばない。外したものは記録に残し、直後の取り消しで戻す。
 */
export async function releasePinsOnVisit(
  db: typeof Database,
  restaurantId: string,
  visitedAt: string,
): Promise<string | null> {
  const visitKind: PinReleaseKind = "visit";
  const [restaurant] = await db
    .select({ pinnedAt: restaurants.pinnedAt, kind: restaurants.pinReleaseKind })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId));
  const colored = await db
    .select()
    .from(restaurantPins)
    .where(
      and(eq(restaurantPins.restaurantId, restaurantId), eq(restaurantPins.releaseKind, visitKind)),
    );
  const pins = colored
    .filter((pin) => isReleasedByVisit(pin.pinnedAt, visitedAt))
    .map((pin) => ({ pinId: pin.pinTypeId, pinnedAt: pin.pinnedAt }));
  const normal =
    restaurant?.pinnedAt &&
    restaurant.kind === visitKind &&
    isReleasedByVisit(restaurant.pinnedAt, visitedAt);
  if (normal) pins.push({ pinId: NORMAL_PIN_ID, pinnedAt: restaurant.pinnedAt! });
  if (pins.length === 0) return null;

  const at = nowIso();
  for (const pin of pins) {
    if (pin.pinId === NORMAL_PIN_ID) continue;
    await db
      .delete(restaurantPins)
      .where(
        and(eq(restaurantPins.restaurantId, restaurantId), eq(restaurantPins.pinTypeId, pin.pinId)),
      );
  }
  await db
    .update(restaurants)
    .set({
      pinsChangedAt: at,
      ...(normal && { pinnedAt: null, pinReleaseKind: null, pinExpiresAt: null }),
    })
    .where(eq(restaurants.id, restaurantId));
  return JSON.stringify({ at, pins } satisfies ReleasedPins);
}

/** 記録の取り消しで、その記録が外したピンを戻す。あとから本人がピンを変えていれば触らない。 */
export async function restoreReleasedPins(
  db: typeof Database,
  restaurantId: string,
  released: string | null,
): Promise<void> {
  if (!released) return;
  const { at, pins } = JSON.parse(released) as ReleasedPins;
  const [restaurant] = await db
    .select({ ownerId: restaurants.ownerId, changedAt: restaurants.pinsChangedAt })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId));
  if (!restaurant || restaurant.changedAt !== at) return;
  const types = await db
    .select({ id: pinTypes.id })
    .from(pinTypes)
    .where(eq(pinTypes.ownerId, restaurant.ownerId));
  for (const { pinId, pinnedAt } of pins) {
    if (pinId === NORMAL_PIN_ID) {
      await db
        .update(restaurants)
        .set({ pinnedAt, pinReleaseKind: "visit", pinExpiresAt: null })
        .where(eq(restaurants.id, restaurantId));
    } else if (types.some((type) => type.id === pinId)) {
      await db
        .insert(restaurantPins)
        .values({ restaurantId, pinTypeId: pinId, pinnedAt, releaseKind: "visit" })
        .onConflictDoNothing();
    }
  }
}
