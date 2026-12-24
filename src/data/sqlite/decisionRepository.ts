import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import type { DecisionRepository, RestaurantRepository } from "@/data/repository";
import type {
  CandidateFilter,
  DecisionHistoryEntry,
  DecisionMode,
  DecisionSession,
  Restaurant,
  StartSessionOptions,
  SwipeResult,
  UndoDecisionResult,
} from "@/domain/models";
import { rankingPoints } from "@/domain/decisionEngine";
import { scoreCandidates } from "@/domain/scoring";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { loadDecisionSession, toRestaurantsWithTags } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { decisionCandidates, decisionSessions, restaurants, visits } from "./schema";
import { newId, nowIso } from "./util";

/** 1文で入れる候補の数。全店からの抽選でも、SQLite の変数の上限を超えないようにする。 */
const CANDIDATE_CHUNK = 500;
/** 一度は確定した決定。履歴に出し、最新の確定を探すときの対象。 */
const DECIDED = ["completed", "replaced", "undone"];

/** docs/database/schema.md `decision_sessions` / `decision_candidates`。 */
export class SqliteDecisionRepository implements DecisionRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly restaurantRepository: RestaurantRepository,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async startSession(
    mode: DecisionMode,
    filter: CandidateFilter,
    opts?: StartSessionOptions,
  ): Promise<DecisionSession> {
    const ownerId = await this.ownerId();

    // アクティブセッションは同時1つ (docs/specs/decide-flow.md #Functional Requirements)。
    await this.db
      .update(decisionSessions)
      .set({ status: "cancelled" })
      .where(and(eq(decisionSessions.ownerId, ownerId), eq(decisionSessions.status, "active")));

    const candidates = await this.restaurantRepository.pickCandidates(
      filter,
      {
        restaurantIds: opts?.restaurantIds,
        excludeIds: opts?.excludeIds,
        ...(opts?.candidateLimit !== undefined
          ? { limit: opts.candidateLimit, orderBy: "decisionPrefilter" as const }
          : {}),
      },
    );
    const scored = scoreCandidates(candidates, { now: new Date(), selectedTagIds: filter.tagIds });
    const sessionScored =
      opts?.candidateLimit !== undefined
        ? [...scored].sort((a, b) => b.score - a.score).slice(0, opts.candidateLimit)
        : scored;

    const now = nowIso();
    const sessionId = newId();
    const [sessionRow] = await this.db
      .insert(decisionSessions)
      .values({
        id: sessionId,
        ownerId,
        mode,
        status: "active",
        filters: JSON.stringify(filter),
        participantCount: opts?.participantCount,
        createdAt: now,
        origin: opts?.origin,
        drawMethod: opts?.draw?.method,
        drawCount: opts?.draw?.count,
        replacesSessionId: opts?.replacesSessionId,
      })
      .returning();

    for (let start = 0; start < sessionScored.length; start += CANDIDATE_CHUNK) {
      await this.db.insert(decisionCandidates).values(
        sessionScored.slice(start, start + CANDIDATE_CHUNK).map(({ restaurant, score }) => ({
          id: newId(),
          sessionId,
          restaurantId: restaurant.id,
          score: Math.round(score),
          swipeResult: mode === "swipe" ? ("pending" as const) : undefined,
        })),
      );
    }

    return loadDecisionSession(this.db, sessionRow);
  }

  async getSession(id: string): Promise<DecisionSession> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(decisionSessions)
      .where(and(eq(decisionSessions.id, id), eq(decisionSessions.ownerId, ownerId)));
    if (!row) {
      throw new Error(`decision session not found: ${id}`);
    }
    return loadDecisionSession(this.db, row);
  }

  async recordSwipe(sessionId: string, restaurantId: string, result: SwipeResult): Promise<void> {
    await this.db
      .update(decisionCandidates)
      .set({ swipeResult: result })
      .where(
        and(
          eq(decisionCandidates.sessionId, sessionId),
          eq(decisionCandidates.restaurantId, restaurantId),
        ),
      );
  }

  async keptCandidates(sessionId: string): Promise<Restaurant[]> {
    const rows = await this.db
      .select({ restaurant: restaurants })
      .from(decisionCandidates)
      .innerJoin(restaurants, eq(decisionCandidates.restaurantId, restaurants.id))
      .where(
        and(
          eq(decisionCandidates.sessionId, sessionId),
          eq(decisionCandidates.swipeResult, "kept"),
          liveRestaurant(await this.ownerId()),
        ),
      );
    return toRestaurantsWithTags(
      this.db,
      rows.map((row) => row.restaurant),
    );
  }

  async castVote(sessionId: string, restaurantId: string): Promise<void> {
    const [row] = await this.db
      .select()
      .from(decisionCandidates)
      .where(
        and(
          eq(decisionCandidates.sessionId, sessionId),
          eq(decisionCandidates.restaurantId, restaurantId),
        ),
      );
    if (!row) {
      return;
    }
    await this.db
      .update(decisionCandidates)
      .set({ tally: row.tally + 1 })
      .where(eq(decisionCandidates.id, row.id));
  }

  async castRanking(sessionId: string, ranked: string[]): Promise<void> {
    const rows = await this.db
      .select()
      .from(decisionCandidates)
      .where(
        and(
          eq(decisionCandidates.sessionId, sessionId),
          inArray(decisionCandidates.restaurantId, ranked),
        ),
      );
    const rowByRestaurantId = new Map(rows.map((row) => [row.restaurantId, row]));

    for (const [index, restaurantId] of ranked.entries()) {
      const points = rankingPoints(index);
      if (points <= 0) continue;
      const row = rowByRestaurantId.get(restaurantId);
      if (!row) continue;
      await this.db
        .update(decisionCandidates)
        .set({ tally: row.tally + points })
        .where(eq(decisionCandidates.id, row.id));
    }
  }

  async dismissRecordPrompt(sessionId: string): Promise<void> {
    await this.db
      .update(decisionSessions)
      .set({ recordPromptDismissedAt: nowIso() })
      .where(eq(decisionSessions.id, sessionId));
  }

  async complete(requestedId: string, decidedRestaurantId: string): Promise<string> {
    const ownerId = await this.ownerId();
    const before = await this.getSession(requestedId);
    if (before.status === "completed" && before.decidedRestaurantId === decidedRestaurantId) {
      return requestedId; // 二重に押された
    }
    // 取り消した決定と、訪問を記録した決定は履歴に残し、決め直しを新しい1回として記録する。
    const sessionId = (await this.mustKeep(before))
      ? await this.copySession(before, { replacesSessionId: before.replacesSessionId })
      : requestedId;
    const [target] = await this.db
      .select({ lastSuggestedAt: restaurants.lastSuggestedAt })
      .from(restaurants)
      .where(and(eq(restaurants.id, decidedRestaurantId), liveRestaurant(ownerId)));
    const now = await this.nextDecidedAt(ownerId);
    // 決めた画面から戻って別の店に決め直したときは、同じ決定の上書きになる。
    const [session] = await this.db
      .update(decisionSessions)
      .set({
        status: "completed",
        decidedRestaurantId,
        completedAt: now,
        previousSuggestedAt: target?.lastSuggestedAt ?? null,
      })
      .where(eq(decisionSessions.id, sessionId))
      .returning({ replaces: decisionSessions.replacesSessionId });
    if (session.replaces) {
      // 代わりが決まったときだけ差し替える。途中でやめたら、元の決定はそのまま残る。
      await this.db
        .update(decisionSessions)
        .set({ status: "replaced" })
        .where(
          and(
            eq(decisionSessions.id, session.replaces),
            eq(decisionSessions.ownerId, ownerId),
            eq(decisionSessions.status, "completed"),
          ),
        );
    }

    await this.db
      .update(restaurants)
      .set({ lastSuggestedAt: now, updatedAt: now })
      .where(and(eq(restaurants.id, decidedRestaurantId), liveRestaurant(ownerId)));
    return sessionId;
  }

  private async mustKeep(session: DecisionSession): Promise<boolean> {
    if (session.status === "undone" || session.status === "replaced") return true;
    if (session.status !== "completed") return false;
    const [visit] = await this.db
      .select({ id: visits.id })
      .from(visits)
      .where(eq(visits.decisionSessionId, session.id))
      .limit(1);
    return !!visit;
  }

  /** 候補と集計を引き継いだ、まだ決めていないセッションを作る。 */
  private async copySession(
    source: DecisionSession,
    options: { replacesSessionId?: string; excludeRestaurantId?: string },
  ): Promise<string> {
    const id = newId();
    await this.db.insert(decisionSessions).values({
      id,
      ownerId: await this.ownerId(),
      mode: source.mode,
      status: "active",
      filters: source.filters ? JSON.stringify(source.filters) : null,
      participantCount: source.participantCount,
      createdAt: nowIso(),
      origin: source.origin,
      drawMethod: source.drawMethod,
      drawCount: source.drawCount,
      replacesSessionId: options.replacesSessionId,
    });
    const candidates = source.candidates.filter(
      ({ restaurantId }) => restaurantId !== options.excludeRestaurantId,
    );
    for (let start = 0; start < candidates.length; start += CANDIDATE_CHUNK) {
      await this.db.insert(decisionCandidates).values(
        candidates
          .slice(start, start + CANDIDATE_CHUNK)
          .map((candidate) => ({ ...candidate, id: newId(), sessionId: id })),
      );
    }
    return id;
  }

  /** 確定の日時。端末の時計が戻っていても、後からした決定が必ず最新になるようにする。 */
  private async nextDecidedAt(ownerId: string): Promise<string> {
    const now = nowIso();
    const latest = await this.latestDecision(ownerId);
    return latest?.completedAt && latest.completedAt >= now
      ? new Date(new Date(latest.completedAt).getTime() + 1).toISOString()
      : now;
  }

  private async latestDecision(ownerId: string) {
    const [row] = await this.db
      .select()
      .from(decisionSessions)
      .where(this.decided(ownerId))
      .orderBy(desc(decisionSessions.completedAt), desc(decisionSessions.id))
      .limit(1);
    return row;
  }

  private decided(ownerId: string) {
    return and(
      eq(decisionSessions.ownerId, ownerId),
      inArray(decisionSessions.status, DECIDED),
      isNotNull(decisionSessions.completedAt),
    );
  }

  async listHistory(query: { limit: number; offset?: number }): Promise<DecisionHistoryEntry[]> {
    const ownerId = await this.ownerId();
    const latest = await this.latestDecision(ownerId);
    const rows = await this.db
      .select({
        session: decisionSessions,
        name: restaurants.name,
        deletedAt: restaurants.deletedAt,
        visitId: sql<
          string | null
        >`(SELECT v.id FROM ${visits} v WHERE v.decision_session_id = ${decisionSessions.id} AND v.deleted_at IS NULL LIMIT 1)`,
      })
      .from(decisionSessions)
      .leftJoin(restaurants, eq(decisionSessions.decidedRestaurantId, restaurants.id))
      .where(this.decided(ownerId))
      .orderBy(desc(decisionSessions.completedAt), desc(decisionSessions.id))
      .limit(query.limit)
      .offset(query.offset ?? 0);
    return rows.map(({ session, name, deletedAt, visitId }) => ({
      id: session.id,
      mode: session.mode as DecisionMode,
      status: session.status as DecisionHistoryEntry["status"],
      decidedAt: session.completedAt!,
      origin: (session.origin as DecisionHistoryEntry["origin"]) ?? undefined,
      drawMethod: (session.drawMethod as DecisionHistoryEntry["drawMethod"]) ?? undefined,
      drawCount: session.drawCount ?? undefined,
      participantCount: session.participantCount ?? undefined,
      filters: session.filters ? JSON.parse(session.filters) : undefined,
      restaurant:
        session.decidedRestaurantId && name !== null
          ? { id: session.decidedRestaurantId, name, inTrash: deletedAt !== null }
          : undefined,
      visitId: visitId ?? undefined,
      undoable: session.status === "completed" && session.id === latest?.id,
    }));
  }

  async undo(sessionId: string): Promise<UndoDecisionResult> {
    const ownerId = await this.ownerId();
    const latest = await this.latestDecision(ownerId);
    if (latest?.id !== sessionId) return "notLatest";
    const [undone] = await this.db
      .update(decisionSessions)
      .set({ status: "undone", undoneAt: nowIso() })
      .where(and(eq(decisionSessions.id, sessionId), eq(decisionSessions.status, "completed")))
      .returning();
    if (!undone) return "alreadyUndone";
    // 決めたことで「提案済み」になった分だけを戻す。その後に別の提案があれば触らない。
    if (undone.decidedRestaurantId && undone.completedAt) {
      await this.db
        .update(restaurants)
        .set({ lastSuggestedAt: undone.previousSuggestedAt })
        .where(
          and(
            eq(restaurants.id, undone.decidedRestaurantId),
            eq(restaurants.ownerId, ownerId),
            eq(restaurants.lastSuggestedAt, undone.completedAt),
          ),
        );
    }
    return "undone";
  }

  async decideAlternative(sessionId: string, restaurantId: string): Promise<string> {
    const previous = await this.getSession(sessionId);
    if (previous.status === "undone") return this.complete(sessionId, restaurantId);
    // 満席だった店を外した候補を引き継ぐ。決め直した店も満席だったとき、同じ集計から続けて選べる。
    const id = await this.copySession(previous, {
      replacesSessionId: sessionId,
      excludeRestaurantId: previous.decidedRestaurantId,
    });
    return this.complete(id, restaurantId);
  }

  async cancel(sessionId: string): Promise<void> {
    await this.db
      .update(decisionSessions)
      .set({ status: "cancelled" })
      .where(eq(decisionSessions.id, sessionId));
  }
}
