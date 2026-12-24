import { and, eq, isNull } from "drizzle-orm";

import type { db as Database } from "./client";
import { restaurants, visits } from "./schema";
import { nowIso } from "./util";

/** ゴミ箱を除いた訪問記録の日付。 */
async function recordedDates(db: typeof Database, restaurantId: string): Promise<string[]> {
  const rows = await db
    .select({ visitedAt: visits.visitedAt })
    .from(visits)
    .where(and(eq(visits.restaurantId, restaurantId), isNull(visits.deletedAt)));
  return rows.map((row) => row.visitedAt).sort();
}

/**
 * 記録の件数より多い分の訪問回数。軽量CSVから復元した店は、回数だけがあって記録が無い。
 * 記録を1件消しただけでその分まで失わないよう、書き換える前に数えておく。
 */
export async function unrecordedVisits(db: typeof Database, restaurantId: string): Promise<number> {
  const [row] = await db
    .select({ visitCount: restaurants.visitCount })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId));
  return Math.max(0, (row?.visitCount ?? 0) - (await recordedDates(db, restaurantId)).length);
}

/** restaurantsの訪問集計を、その店に残っている訪問記録から引き直す。 */
export async function syncVisitAggregates(
  db: typeof Database,
  ownerId: string,
  restaurantId: string,
  { unrecorded = 0, removedVisitedAt }: { unrecorded?: number; removedVisitedAt?: string } = {},
): Promise<void> {
  const dates = await recordedDates(db, restaurantId);
  if (unrecorded > 0) {
    // 記録の無い訪問の最終日は、消した記録の日付でなければ残す。
    const [row] = await db
      .select({ lastVisitedAt: restaurants.lastVisitedAt })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId));
    if (row?.lastVisitedAt && row.lastVisitedAt !== removedVisitedAt) {
      dates.push(row.lastVisitedAt);
      dates.sort();
    }
  }
  const visitCount = unrecorded + (await recordedDates(db, restaurantId)).length;
  await db
    .update(restaurants)
    .set({
      visited: visitCount > 0 ? 1 : 0,
      visitCount,
      lastVisitedAt: dates.at(-1) ?? null,
      updatedAt: nowIso(),
    })
    .where(and(eq(restaurants.id, restaurantId), eq(restaurants.ownerId, ownerId)));
}
