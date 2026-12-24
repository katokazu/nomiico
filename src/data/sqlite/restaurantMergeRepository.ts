import { and, count, eq, inArray, isNull, or } from "drizzle-orm";

import type { MergeReferences, RestaurantMergeRepository } from "@/data/repository";
import type { SwipeResult } from "@/domain/models";
import { isPinActive } from "@/domain/pins";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import {
  decisionCandidates,
  decisionSessions,
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantPhotos,
  restaurantPins,
  restaurants,
  restaurantTags,
  viewHistory,
  visits,
} from "./schema";
import { loadPhotosByRestaurantId, writePhotos } from "./photoRows";
import { nowIso } from "./util";

type RestaurantRow = typeof restaurants.$inferSelect;

/**
 * 店舗の統合で動かす参照 (docs/specs/save-and-browse.md A3)。
 * restaurants を参照する表の多くは ON DELETE CASCADE なので、先に行を消すと訪問や写真まで失う。
 * 必ずすべての参照を付け替え、残っていないことを確かめてから、まとめる側の行を消す。
 * 新しく restaurants を参照する表を足したら、ここにも加えること。
 */
export class SqliteRestaurantMergeRepository implements RestaurantMergeRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async getReferences(restaurantId: string): Promise<MergeReferences> {
    const [visitRows] = await this.db
      .select({ value: count() })
      .from(visits)
      .where(and(eq(visits.restaurantId, restaurantId), isNull(visits.deletedAt)));
    const [decisionRows] = await this.db
      .select({ value: count() })
      .from(decisionSessions)
      .where(eq(decisionSessions.decidedRestaurantId, restaurantId));
    return { visits: visitRows.value, decisions: decisionRows.value };
  }

  async findActiveSessionIds(restaurantIds: string[]): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ id: decisionSessions.id })
      .from(decisionSessions)
      .innerJoin(decisionCandidates, eq(decisionCandidates.sessionId, decisionSessions.id))
      .where(
        and(
          eq(decisionSessions.ownerId, await this.ownerId()),
          eq(decisionSessions.status, "active"),
          inArray(decisionCandidates.restaurantId, restaurantIds),
        ),
      );
    return rows.map((row) => row.id);
  }

  async absorb(keepId: string, dropId: string, unrecordedVisits: number): Promise<void> {
    const ownerId = await this.ownerId();
    const [keep, drop] = [await this.findOwned(keepId), await this.findOwned(dropId)];
    if (keepId === dropId || !keep || !drop) throw new Error("統合する店舗が見つかりません");

    await this.db
      .update(visits)
      .set({ restaurantId: keepId })
      .where(and(eq(visits.restaurantId, dropId), eq(visits.ownerId, ownerId)));
    await this.db
      .update(decisionSessions)
      .set({ decidedRestaurantId: keepId })
      .where(
        and(
          eq(decisionSessions.decidedRestaurantId, dropId),
          eq(decisionSessions.ownerId, ownerId),
        ),
      );
    await this.moveCandidates(keepId, dropId);
    await this.moveLabels(keepId, dropId);
    await this.movePins(keepId, dropId);
    await this.movePhotos(keepId, dropId);
    await this.moveViewHistory(keepId, dropId);
    await this.assertNoReferences(dropId);
    await this.mergeRow(keep, drop, unrecordedVisits);
    await this.db.delete(restaurants).where(eq(restaurants.id, dropId));
  }

  private async findOwned(id: string): Promise<RestaurantRow | undefined> {
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), liveRestaurant(await this.ownerId())));
    return row;
  }

  /** 同じ抽選に両方が入っていたら1行にまとめる。票や点は足し、過去の合計を変えない。 */
  private async moveCandidates(keepId: string, dropId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(decisionCandidates)
      .where(
        or(
          eq(decisionCandidates.restaurantId, keepId),
          eq(decisionCandidates.restaurantId, dropId),
        ),
      );
    const kept = new Map(
      rows.filter((row) => row.restaurantId === keepId).map((row) => [row.sessionId, row]),
    );
    for (const row of rows.filter((item) => item.restaurantId === dropId)) {
      const twin = kept.get(row.sessionId);
      if (!twin) continue;
      await this.db
        .update(decisionCandidates)
        .set({
          tally: twin.tally + row.tally,
          score: pick(Math.max, twin.score, row.score),
          rank: pick(Math.min, twin.rank, row.rank),
          swipeResult: mergeSwipe(twin.swipeResult, row.swipeResult),
        })
        .where(eq(decisionCandidates.id, twin.id));
      await this.db.delete(decisionCandidates).where(eq(decisionCandidates.id, row.id));
    }
    await this.db
      .update(decisionCandidates)
      .set({ restaurantId: keepId })
      .where(eq(decisionCandidates.restaurantId, dropId));
  }

  private async moveLabels(keepId: string, dropId: string): Promise<void> {
    for (const table of [restaurantTags, restaurantGenres, restaurantAreas, restaurantLists]) {
      const rows = await this.db.select().from(table).where(eq(table.restaurantId, dropId));
      if (rows.length > 0) {
        await this.db
          .insert(table)
          .values(rows.map((row) => ({ ...row, restaurantId: keepId })) as never)
          .onConflictDoNothing();
      }
      await this.db.delete(table).where(eq(table.restaurantId, dropId));
    }
  }

  /** 両方に同じ種類が付いていたら、新しく付けた方の日時と解除条件を残す。 */
  private async movePins(keepId: string, dropId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(restaurantPins)
      .where(inArray(restaurantPins.restaurantId, [keepId, dropId]));
    const now = nowIso();
    const kept = new Map(
      rows.filter((row) => row.restaurantId === keepId).map((row) => [row.pinTypeId, row]),
    );
    for (const row of rows.filter((item) => item.restaurantId === dropId)) {
      const twin = kept.get(row.pinTypeId);
      const wins =
        isPinActive(row.expiresAt, now) &&
        (!twin || !isPinActive(twin.expiresAt, now) || row.pinnedAt > twin.pinnedAt);
      if (!wins) continue;
      const { pinnedAt, releaseKind, expiresAt } = row;
      await this.db
        .insert(restaurantPins)
        .values({ ...row, restaurantId: keepId })
        .onConflictDoUpdate({
          target: [restaurantPins.restaurantId, restaurantPins.pinTypeId],
          set: { pinnedAt, releaseKind, expiresAt },
        });
    }
    await this.db.delete(restaurantPins).where(eq(restaurantPins.restaurantId, dropId));
  }

  /** 写真は両方残す。残す店の後ろに、同じ画像を重ねずに足す。 */
  private async movePhotos(keepId: string, dropId: string): Promise<void> {
    const photos = await loadPhotosByRestaurantId(this.db, [keepId, dropId]);
    const moved = photos.get(dropId) ?? [];
    if (moved.length > 0) {
      await writePhotos(this.db, keepId, [...(photos.get(keepId) ?? []), ...moved]);
    }
    await this.db.delete(restaurantPhotos).where(eq(restaurantPhotos.restaurantId, dropId));
  }

  private async moveViewHistory(keepId: string, dropId: string): Promise<void> {
    const rows = await this.db
      .select()
      .from(viewHistory)
      .where(inArray(viewHistory.restaurantId, [keepId, dropId]));
    const latest = rows.sort((a, b) => b.viewedAt.localeCompare(a.viewedAt))[0];
    if (!latest) return;
    // 店ごとに1行の制約があるため、新しい方だけを残してから付け替える。
    for (const row of rows) {
      if (row.id !== latest.id) await this.db.delete(viewHistory).where(eq(viewHistory.id, row.id));
    }
    await this.db
      .update(viewHistory)
      .set({ restaurantId: keepId })
      .where(eq(viewHistory.id, latest.id));
  }

  /** 食い違った参照(別の所有者の行など)が残っていれば、消さずに全体を取り消す。 */
  private async assertNoReferences(dropId: string): Promise<void> {
    const { decisions } = await this.getReferences(dropId);
    // ゴミ箱の記録も含めて数える(残っていれば、店の削除に巻き込まれて消えてしまう)。
    const [{ value: visitCount }] = await this.db
      .select({ value: count() })
      .from(visits)
      .where(eq(visits.restaurantId, dropId));
    const [candidates] = await this.db
      .select({ value: count() })
      .from(decisionCandidates)
      .where(eq(decisionCandidates.restaurantId, dropId));
    if (visitCount + decisions + candidates.value > 0) {
      throw new Error("付け替えられない記録が残っています");
    }
  }

  private async mergeRow(
    keep: RestaurantRow,
    drop: RestaurantRow,
    unrecordedVisits: number,
  ): Promise<void> {
    const recorded = await this.db
      .select({ visitedAt: visits.visitedAt })
      .from(visits)
      .where(and(eq(visits.restaurantId, keep.id), isNull(visits.deletedAt)));
    const visitCount = recorded.length + unrecordedVisits;
    const dates = recorded.map((row) => row.visitedAt);
    // 履歴にない訪問を残すなら、その最終日も候補に含める。
    if (unrecordedVisits > 0 || dates.length === 0) {
      dates.push(...[keep.lastVisitedAt, drop.lastVisitedAt].filter((at): at is string => !!at));
    }
    await this.db
      .update(restaurants)
      .set({
        visitCount,
        visited: visitCount > 0 || keep.visited || drop.visited ? 1 : 0,
        lastVisitedAt: dates.sort().at(-1) ?? null,
        createdAt: keep.createdAt < drop.createdAt ? keep.createdAt : drop.createdAt,
        ...mergeNormalPin(keep, drop),
        pinsChangedAt: nowIso(),
        lastSuggestedAt: latestOf(keep.lastSuggestedAt, drop.lastSuggestedAt),
        rawMetadata: keep.rawMetadata ?? drop.rawMetadata,
        sourceType: keep.sourceUrl ? keep.sourceType : drop.sourceType,
        // 取り込みの取り消しで、まとめた店と両店の訪問記録が消えないように切り離す。
        importBatchId: null,
        updatedAt: nowIso(),
      })
      .where(eq(restaurants.id, keep.id));
  }
}

/** 期限切れでない方、両方有効なら新しく付けた方の通常ピンを残す。 */
function mergeNormalPin(
  keep: RestaurantRow,
  drop: RestaurantRow,
): Pick<RestaurantRow, "pinnedAt" | "pinReleaseKind" | "pinExpiresAt"> {
  const now = nowIso();
  const [winner] = [keep, drop]
    .filter((row) => row.pinnedAt && isPinActive(row.pinExpiresAt, now))
    .sort((a, b) => b.pinnedAt!.localeCompare(a.pinnedAt!));
  return {
    pinnedAt: winner?.pinnedAt ?? null,
    pinReleaseKind: winner?.pinReleaseKind ?? null,
    pinExpiresAt: winner?.pinExpiresAt ?? null,
  };
}

function latestOf(a: string | null, b: string | null): string | null {
  if (!a || !b) return a ?? b;
  return a > b ? a : b;
}

function pick(
  choose: (a: number, b: number) => number,
  a: number | null,
  b: number | null,
): number | null {
  return a === null || b === null ? (a ?? b) : choose(a, b);
}

/** どちらかを候補に残していれば残す。 */
function mergeSwipe(a: string | null, b: string | null): SwipeResult | null {
  for (const result of ["kept", "rejected", "pending"] as const) {
    if (a === result || b === result) return result;
  }
  return null;
}
