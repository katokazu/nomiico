import { and, asc, desc, eq, gte, isNotNull, isNull, lt, notInArray, sql } from "drizzle-orm";

import type { VisitRepository } from "@/data/repository";
import type {
  AddVisitInput,
  DecisionSession,
  RecentVisitsQuery,
  Restaurant,
  Visit,
  VisitPage,
} from "@/domain/models";
import { normalizeSearchText } from "@/domain/searchText";

import type { db as Database } from "./client";
import { liveRestaurant, liveVisit } from "./conditions";
import { loadDecisionSession, toVisit } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { releasePinsOnVisit, restoreReleasedPins } from "./pinRepository";
import { decisionSessions, restaurants, visits } from "./schema";
import { newId, nowIso } from "./util";
import { syncVisitAggregates, unrecordedVisits } from "./visitAggregates";
import { toStoredImagePath } from "./imagePath";

/** docs/database/schema.md `visits`。 */
export class SqliteVisitRepository implements VisitRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async addVisit(input: AddVisitInput): Promise<Visit> {
    const ownerId = await this.ownerId();
    const visitedAt = input.visitedAt ?? nowIso();
    const [live] = await this.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.id, input.restaurantId), liveRestaurant(ownerId)));
    if (!live) throw new Error(`restaurant not found: ${input.restaurantId}`);

    const releasedPins = await releasePinsOnVisit(this.db, input.restaurantId, visitedAt);
    const [row] = await this.db
      .insert(visits)
      .values({
        id: newId(),
        ownerId,
        restaurantId: input.restaurantId,
        decisionSessionId: input.decisionSessionId,
        visitedAt,
        rating: input.rating,
        memo: input.memo,
        companion: input.companion,
        revisit: input.revisit,
        photoUri: toStoredImagePath(input.photoUri),
        releasedPins,
        createdAt: nowIso(),
      })
      .returning();

    // 訪問追加時にrestaurants.visited/visit_count/last_visited_atも更新する
    // (docs/api/api-design.md VisitRepository.addVisit)。
    await this.db
      .update(restaurants)
      .set({
        visited: 1,
        visitCount: sql`${restaurants.visitCount} + 1`,
        lastVisitedAt: sql`CASE WHEN ${restaurants.lastVisitedAt} IS NULL OR ${restaurants.lastVisitedAt} < ${visitedAt} THEN ${visitedAt} ELSE ${restaurants.lastVisitedAt} END`,
        updatedAt: nowIso(),
      })
      .where(and(eq(restaurants.id, input.restaurantId), eq(restaurants.ownerId, ownerId)));

    return toVisit(row);
  }

  async findById(id: string): Promise<Visit | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(visits)
      .where(and(eq(visits.id, id), liveVisit(ownerId)));
    return row ? toVisit(row) : null;
  }

  async listByRestaurant(restaurantId: string): Promise<Visit[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(visits)
      .where(and(liveVisit(ownerId), eq(visits.restaurantId, restaurantId)))
      // 同日の記録はvisited_atが同値になるため、idでタイブレークして並びを固定する。
      // 店舗詳細は先頭数件だけを「直近」として出すので、不定だとどれが出るか変わってしまう。
      .orderBy(desc(visits.visitedAt), desc(visits.id));
    return rows.map(toVisit);
  }

  async listRecent({ limit, offset, direction = "desc" }: RecentVisitsQuery = {}): Promise<
    Visit[]
  > {
    const ownerId = await this.ownerId();
    // 並び順はDB側で決める。ページングでは1ページぶんしか手元に無いため、
    // 取得後にJSで反転すると古い順が壊れる。
    //
    // visited_atは日付のみ(カレンダー選択)なので同日の記録は同値になる。同値の並びは
    // SQLiteのソートでは不定で、LIMIT/OFFSETのページごとに別のクエリとして評価される。
    // idでタイブレークして全順序にしないと、ページ境界にまたがる同日グループで
    // 記録が重複したり抜け落ちたりする。
    const order =
      direction === "asc"
        ? [asc(visits.visitedAt), asc(visits.id)]
        : [desc(visits.visitedAt), desc(visits.id)];
    const query = this.db
      .select()
      .from(visits)
      .where(liveVisit(ownerId))
      .orderBy(...order)
      .$dynamic();
    // limit省略時は全件(書き出し/バックアップ)。OFFSETはSQLite仕様上LIMITとセットでのみ効く。
    if (limit !== undefined) {
      query.limit(limit);
      if (offset !== undefined) {
        query.offset(offset);
      }
    }
    return (await query).map(toVisit);
  }

  async listRecentPage({
    limit,
    ...rest
  }: RecentVisitsQuery & { limit: number }): Promise<VisitPage> {
    // 1件多く引き、余りが出たかで次ページの有無を判定する。件数がlimitちょうどかで
    // 判定すると、総数がlimitの倍数のとき終端でも続きがあるように見え、「もっと見る」を
    // 押しても何も増えない空振りになる。余分な1件は次ページの先頭なので返さない。
    const lookahead = await this.listRecent({ ...rest, limit: limit + 1 });
    const hasMore = lookahead.length > limit;
    return { visits: hasMore ? lookahead.slice(0, limit) : lookahead, hasMore };
  }

  async updateVisit(id: string, patch: Partial<Visit>): Promise<Visit> {
    const ownerId = await this.ownerId();
    // 任意項目はキーが渡されたら値で上書きし、undefinedならNULLへ戻す
    // (restaurantRepository.updateのthumbnailUrl等と同じ規約。記録編集のクリア用)。
    const values: Partial<typeof visits.$inferInsert> = {};
    if ("rating" in patch) values.rating = patch.rating ?? null;
    if ("memo" in patch) values.memo = patch.memo ?? null;
    if ("companion" in patch) values.companion = patch.companion ?? null;
    if ("revisit" in patch) values.revisit = patch.revisit ?? null;
    if ("photoUri" in patch) values.photoUri = toStoredImagePath(patch.photoUri) ?? null;
    if (patch.visitedAt !== undefined) values.visitedAt = patch.visitedAt;

    const current = await this.findById(id);
    if (!current) throw new Error(`visit not found: ${id}`);
    const unrecorded = await unrecordedVisits(this.db, current.restaurantId);
    await this.db.update(visits).set(values).where(and(eq(visits.id, id), liveVisit(ownerId)));

    const [row] = await this.db
      .select()
      .from(visits)
      .where(and(eq(visits.id, id), liveVisit(ownerId)));
    if (!row) {
      throw new Error(`visit not found: ${id}`);
    }

    // 行った日を編集すると最終訪問日が変わりうる(前へも後ろへも動く)。
    // restaurants.last_visited_atは探すタブのソートとスコアリングが読むため、
    // addVisit/deleteVisitと同じく残存記録から引き直す。
    if (values.visitedAt !== undefined) {
      await syncVisitAggregates(this.db, ownerId, row.restaurantId, { unrecorded });
    }
    return toVisit(row);
  }

  async deleteVisit(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    const [target] = await this.db
      .select()
      .from(visits)
      .where(and(eq(visits.id, id), liveVisit(ownerId)));
    if (!target) {
      return;
    }

    const unrecorded = await unrecordedVisits(this.db, target.restaurantId);
    await this.db.delete(visits).where(and(eq(visits.id, id), liveVisit(ownerId)));

    // 削除後の残存記録からrestaurantsの訪問集計を再計算する(addVisitと対になる規約)。
    await syncVisitAggregates(this.db, ownerId, target.restaurantId, {
      unrecorded,
      removedVisitedAt: target.visitedAt,
    });
  }

  async undoRecordedVisit(
    id: string,
    before: Pick<Restaurant, "visited" | "visitCount" | "lastVisitedAt">,
  ): Promise<void> {
    const ownerId = await this.ownerId();
    const [target] = await this.db
      .select()
      .from(visits)
      .where(and(eq(visits.id, id), liveVisit(ownerId)));
    if (!target) return;
    await this.deleteVisit(id);
    await restoreReleasedPins(this.db, target.restaurantId, target.releasedPins);
    // 取り消すまでの間に別の記録が増えていれば、その分は残す。
    const recorded = await this.listByRestaurant(target.restaurantId);
    const lastVisitedAt = [recorded[0]?.visitedAt, before.lastVisitedAt]
      .filter((at): at is string => !!at)
      .sort()
      .at(-1);
    await this.db
      .update(restaurants)
      .set({
        visited: before.visited || recorded.length > 0 ? 1 : 0,
        visitCount: Math.max(before.visitCount, recorded.length),
        lastVisitedAt: lastVisitedAt ?? null,
        updatedAt: nowIso(),
      })
      .where(and(eq(restaurants.id, target.restaurantId), eq(restaurants.ownerId, ownerId)));
  }

  async findBySession(sessionId: string): Promise<Visit | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(visits)
      .where(and(liveVisit(ownerId), eq(visits.decisionSessionId, sessionId)));
    return row ? toVisit(row) : null;
  }

  async recordDecidedVisit(sessionId: string): Promise<{ visit: Visit; created: boolean }> {
    const ownerId = await this.ownerId();
    const existing = await this.findBySession(sessionId);
    if (existing) return { visit: existing, created: false };

    const [session] = await this.db
      .select()
      .from(decisionSessions)
      .where(and(eq(decisionSessions.id, sessionId), eq(decisionSessions.ownerId, ownerId)));
    if (
      session?.status !== "completed" ||
      !session.decidedRestaurantId ||
      !session.completedAt
    ) {
      throw new Error(`decided session not found: ${sessionId}`);
    }
    // フォームからの記録と同じく、端末の現地日の正午で持つ(日付のみの記録)。
    const decided = new Date(session.completedAt);
    const visitedAt = new Date(
      decided.getFullYear(),
      decided.getMonth(),
      decided.getDate(),
      12,
    ).toISOString();
    const visit = await this.addVisit({
      restaurantId: session.decidedRestaurantId,
      decisionSessionId: sessionId,
      visitedAt,
    });
    return { visit, created: true };
  }

  async searchVisits(query: string): Promise<Visit[]> {
    const key = normalizeSearchText(query);
    if (!key) return [];
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({ visit: visits, name: restaurants.searchName })
      .from(visits)
      .leftJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(liveVisit(ownerId))
      .orderBy(desc(visits.visitedAt), desc(visits.id));
    // メモと同行者は検索用の列を持たないので、かな・全角半角の違いは読み出してから吸収する。
    return rows
      .filter(
        ({ visit, name }) =>
          (name ?? "").includes(key) ||
          normalizeSearchText(visit.memo).includes(key) ||
          normalizeSearchText(visit.companion).includes(key),
      )
      .map(({ visit }) => toVisit(visit));
  }

  async listBetween(from: string, to: string): Promise<Visit[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(visits)
      .where(
        and(liveVisit(ownerId), gte(visits.visitedAt, from), lt(visits.visitedAt, to)),
      )
      .orderBy(desc(visits.visitedAt), desc(visits.id));
    return rows.map(toVisit);
  }

  async findPendingRecordPrompt(): Promise<DecisionSession | null> {
    const ownerId = await this.ownerId();

    const recordedSessionIds = this.db
      .select({ id: visits.decisionSessionId })
      .from(visits)
      .where(and(isNotNull(visits.decisionSessionId), isNull(visits.deletedAt)));

    const [row] = await this.db
      .select({ session: decisionSessions })
      .from(decisionSessions)
      // ゴミ箱の店について「行った？」とは聞かない。
      .innerJoin(
        restaurants,
        and(eq(decisionSessions.decidedRestaurantId, restaurants.id), liveRestaurant(ownerId)),
      )
      .where(
        and(
          eq(decisionSessions.ownerId, ownerId),
          eq(decisionSessions.status, "completed"),
          isNotNull(decisionSessions.decidedRestaurantId),
          isNull(decisionSessions.recordPromptDismissedAt),
          notInArray(decisionSessions.id, recordedSessionIds),
        ),
      )
      .orderBy(desc(decisionSessions.completedAt));

    if (!row) {
      return null;
    }
    return loadDecisionSession(this.db, row.session);
  }
}
