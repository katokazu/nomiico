import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import type { ListRepository } from "@/data/repository";
import type { RestaurantList } from "@/domain/models";
import { serializeSmartRule, type SmartCriteria, type SmartList } from "@/domain/smartList";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { buildSmartListConditions } from "./criteriaConditions";
import { toList } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { lists, restaurantLists, restaurants, userSettings } from "./schema";
import { newId, nowIso } from "./util";

/** いま選んでいるリストを返す関数。null = 「すべて」。RestaurantRepository が絞り込みに使う。 */
export type ActiveListProvider = () => Promise<RestaurantList | null>;

/**
 * リスト (docs/specs/lists.md、docs/database/schema.md `lists`)。
 * アクティブなリストは候補抽出・一覧・検索のたびに引くため、メモリに持って DB 読み出しを減らす。
 * 書き換えはこのリポジトリ経由に限るので、ここで持つ値が常に最新になる。
 */
export class SqliteListRepository implements ListRepository {
  /** undefined = まだ読んでいない。 */
  private activeCache: string | null | undefined;

  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listLists(): Promise<RestaurantList[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(lists)
      .where(eq(lists.ownerId, ownerId))
      .orderBy(asc(lists.sortOrder), asc(lists.createdAt));
    return rows.map(toList);
  }

  async listListsWithCounts(): Promise<(RestaurantList & { restaurantCount: number })[]> {
    const all = await this.listLists();
    if (all.length === 0) return [];
    const counts = await this.db
      .select({ listId: restaurantLists.listId, c: sql<number>`count(*)` })
      .from(restaurantLists)
      .innerJoin(restaurants, eq(restaurantLists.restaurantId, restaurants.id))
      .where(
        and(
          inArray(
            restaurantLists.listId,
            all.map((list) => list.id),
          ),
          eq(restaurants.archived, 0),
          isNull(restaurants.deletedAt),
        ),
      )
      .groupBy(restaurantLists.listId);
    const countMap = new Map(counts.map((row) => [row.listId, Number(row.c)]));
    return Promise.all(
      all.map(async (list) => ({
        ...list,
        restaurantCount: list.smart
          ? await this.countSmartMatches(list.smart)
          : (countMap.get(list.id) ?? 0),
      })),
    );
  }

  async countSmartMatches(smart: SmartList): Promise<number> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(restaurants)
      .where(
        and(
          liveRestaurant(ownerId),
          eq(restaurants.archived, 0),
          ...(await buildSmartListConditions(this.db, ownerId, smart, new Date())),
        ),
      );
    return Number(row?.count ?? 0);
  }

  async createList(
    name: string,
    icon?: string,
    color?: string,
    criteria?: SmartCriteria,
  ): Promise<RestaurantList> {
    const ownerId = await this.ownerId();
    const trimmed = name.trim();
    if (!trimmed) throw new Error("list name is empty");
    const [last] = await this.db
      .select({ max: sql<number | null>`max(${lists.sortOrder})` })
      .from(lists)
      .where(eq(lists.ownerId, ownerId));
    const now = nowIso();
    const [row] = await this.db
      .insert(lists)
      .values({
        id: newId(),
        ownerId,
        name: trimmed,
        icon,
        color,
        rule: criteria && serializeSmartRule(criteria),
        sortOrder: (last?.max ?? -1) + 1,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return toList(row);
  }

  async updateList(
    id: string,
    patch: { name?: string; icon?: string; color?: string; criteria?: SmartCriteria },
  ): Promise<RestaurantList> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof lists.$inferInsert> = { updatedAt: nowIso() };
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (!trimmed) throw new Error("list name is empty");
      values.name = trimmed;
    }
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    // 固定リストを条件のリストに変えると、入れてあった店が見えなくなるため、種類は変えない。
    if (patch.criteria) values.rule = serializeSmartRule(patch.criteria);
    const [row] = await this.db
      .update(lists)
      .set(values)
      .where(
        and(
          eq(lists.id, id),
          eq(lists.ownerId, ownerId),
          patch.criteria ? isNotNull(lists.rule) : undefined,
        ),
      )
      .returning();
    if (!row) throw new Error(`list not found: ${id}`);
    return toList(row);
  }

  async deleteList(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    const wasActive = (await this.getActiveListId()) === id;
    await this.db.delete(lists).where(and(eq(lists.id, id), eq(lists.ownerId, ownerId)));
    if (wasActive) await this.setActiveListId(null);
  }

  async setRestaurantLists(restaurantId: string, listIds: string[]): Promise<void> {
    await this.db.delete(restaurantLists).where(eq(restaurantLists.restaurantId, restaurantId));
    const unique = await this.fixedOnly([...new Set(listIds)]);
    if (unique.length === 0) return;
    const now = nowIso();
    await this.db
      .insert(restaurantLists)
      .values(unique.map((listId) => ({ restaurantId, listId, addedAt: now })));
  }

  async addRestaurantsToList(listId: string, restaurantIds: string[]): Promise<void> {
    const unique = [...new Set(restaurantIds)];
    if (unique.length === 0 || (await this.fixedOnly([listId])).length === 0) return;
    const now = nowIso();
    await this.db
      .insert(restaurantLists)
      .values(unique.map((restaurantId) => ({ restaurantId, listId, addedAt: now })))
      .onConflictDoNothing();
  }

  /** スマートリストの店は条件で決まる。手での所属は書き込まない。 */
  private async fixedOnly(listIds: string[]): Promise<string[]> {
    if (listIds.length === 0) return [];
    const rows = await this.db
      .select({ id: lists.id })
      .from(lists)
      .where(and(inArray(lists.id, listIds), isNull(lists.rule)));
    const fixed = new Set(rows.map(({ id }) => id));
    return listIds.filter((id) => fixed.has(id));
  }

  async getActiveListId(): Promise<string | null> {
    if (this.activeCache !== undefined) return this.activeCache;
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select({ id: lists.id })
      .from(userSettings)
      .innerJoin(lists, eq(userSettings.activeListId, lists.id))
      .where(and(eq(userSettings.ownerId, ownerId), eq(lists.ownerId, ownerId)));
    // 指していたリストが消えていれば(別経路の削除・復元など)「すべて」として扱う。
    this.activeCache = row?.id ?? null;
    return this.activeCache;
  }

  async getActiveList(): Promise<RestaurantList | null> {
    const id = await this.getActiveListId();
    if (!id) return null;
    const [row] = await this.db.select().from(lists).where(eq(lists.id, id));
    return row ? toList(row) : null;
  }

  async getAutoAddList(): Promise<RestaurantList | null> {
    const list = await this.getActiveList();
    return list && !list.smart ? list : null;
  }

  async setActiveListId(listId: string | null): Promise<void> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    // 既定行が未作成でも書けるよう upsert にする(settingsRepository.getSettings と同じ契約)。
    await this.db
      .insert(userSettings)
      .values({ ownerId, activeListId: listId, updatedAt: now })
      .onConflictDoUpdate({
        target: userSettings.ownerId,
        set: { activeListId: listId, updatedAt: now },
      });
    this.activeCache = undefined;
    await this.getActiveListId();
  }
}
