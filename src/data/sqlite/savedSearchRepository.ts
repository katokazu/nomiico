import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { SavedSearchRepository } from "@/data/repository";
import {
  candidateFilterKey,
  isEmptyCandidateFilter,
  normalizeCandidateFilter,
} from "@/domain/candidateFilterCriteria";
import type { CandidateFilter, RestaurantSearchCriteria, SavedSearch } from "@/domain/models";
import { criteriaKey, isEmptyCriteria, normalizeCriteria } from "@/domain/searchCriteria";

import type { db as Database } from "./client";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { savedSearches } from "./schema";
import { newId, nowIso } from "./util";

/** 履歴の保持上限。超過分は古い順に削除する (docs/specs/search-tab.md #検索履歴)。 */
export const SEARCH_HISTORY_LIMIT = 10;

export const DECISION_CRITERIA_KEY_PREFIX = "decision:";
type SavedConditionScope = "search" | "decision";

/**
 * 探すタブと決定モード共通フォームの条件履歴/お気に入り条件のDrizzle実装。
 * テーブルは同じ `saved_searches` を使い、決定条件は criteria_key の接頭辞で分離する。
 */
export class SqliteSavedSearchRepository implements SavedSearchRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listHistory(): Promise<SavedSearch[]> {
    return this.listByKind("history", "search");
  }

  async addHistory(criteria: RestaurantSearchCriteria): Promise<void> {
    if (isEmptyCriteria(criteria)) {
      return;
    }
    const normalized = normalizeCriteria(criteria);
    await this.addHistoryByScope("search", normalized, criteriaKey(normalized));
  }

  async listFavorites(): Promise<SavedSearch[]> {
    return this.listByKind("favorite", "search");
  }

  async addFavorite(name: string, criteria: RestaurantSearchCriteria): Promise<SavedSearch> {
    const normalized = normalizeCriteria(criteria);
    return this.addFavoriteByScope("search", name, normalized, criteriaKey(normalized));
  }

  async listDecisionHistory(): Promise<SavedSearch<CandidateFilter>[]> {
    return this.listByKind("history", "decision") as Promise<SavedSearch<CandidateFilter>[]>;
  }

  async addDecisionHistory(criteria: CandidateFilter): Promise<void> {
    if (isEmptyCandidateFilter(criteria)) {
      return;
    }
    const normalized = normalizeCandidateFilter(criteria);
    await this.addHistoryByScope("decision", normalized, decisionCriteriaKey(normalized));
  }

  async listDecisionFavorites(): Promise<SavedSearch<CandidateFilter>[]> {
    return this.listByKind("favorite", "decision") as Promise<SavedSearch<CandidateFilter>[]>;
  }

  async addDecisionFavorite(
    name: string,
    criteria: CandidateFilter,
  ): Promise<SavedSearch<CandidateFilter>> {
    const normalized = normalizeCandidateFilter(criteria);
    return this.addFavoriteByScope(
      "decision",
      name,
      normalized,
      decisionCriteriaKey(normalized),
    ) as Promise<SavedSearch<CandidateFilter>>;
  }

  async deleteFavorite(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .delete(savedSearches)
      .where(and(eq(savedSearches.id, id), eq(savedSearches.ownerId, ownerId)));
  }

  private async addHistoryByScope(
    scope: SavedConditionScope,
    criteria: RestaurantSearchCriteria | CandidateFilter,
    key: string,
  ): Promise<void> {
    const ownerId = await this.ownerId();
    const now = nowIso();

    const [existing] = await this.db
      .select()
      .from(savedSearches)
      .where(
        and(
          eq(savedSearches.ownerId, ownerId),
          eq(savedSearches.kind, "history"),
          eq(savedSearches.criteriaKey, key),
        ),
      );
    if (existing) {
      await this.db
        .update(savedSearches)
        .set({ updatedAt: now })
        .where(eq(savedSearches.id, existing.id));
      return;
    }

    await this.db.insert(savedSearches).values({
      id: newId(),
      ownerId,
      kind: "history",
      criteria: JSON.stringify(criteria),
      criteriaKey: key,
      createdAt: now,
      updatedAt: now,
    });

    const rows = await this.db
      .select({ id: savedSearches.id, criteriaKey: savedSearches.criteriaKey })
      .from(savedSearches)
      .where(and(eq(savedSearches.ownerId, ownerId), eq(savedSearches.kind, "history")))
      .orderBy(asc(savedSearches.updatedAt), sql`rowid`);
    const scopedRows = rows.filter((row) => matchesScope(row.criteriaKey, scope));
    for (const row of scopedRows.slice(0, Math.max(0, scopedRows.length - SEARCH_HISTORY_LIMIT))) {
      await this.db.delete(savedSearches).where(eq(savedSearches.id, row.id));
    }
  }

  private async addFavoriteByScope(
    scope: SavedConditionScope,
    name: string,
    criteria: RestaurantSearchCriteria | CandidateFilter,
    key: string,
  ): Promise<SavedSearch> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const [row] = await this.db
      .insert(savedSearches)
      .values({
        id: newId(),
        ownerId,
        kind: "favorite",
        name: name.trim() || "お気に入り条件",
        criteria: JSON.stringify(criteria),
        criteriaKey: key,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return toSavedSearch(row, scope);
  }

  private async listByKind(
    kind: SavedSearch["kind"],
    scope: SavedConditionScope,
  ): Promise<SavedSearch[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(savedSearches)
      .where(and(eq(savedSearches.ownerId, ownerId), eq(savedSearches.kind, kind)))
      // 同じ時刻なら、あとから足した行を新しいとみなす。
      .orderBy(desc(savedSearches.updatedAt), sql`rowid DESC`)
      .limit(100);
    const scoped = rows.filter((row) => matchesScope(row.criteriaKey, scope));
    return scoped.slice(0, kind === "history" ? SEARCH_HISTORY_LIMIT : 100).map((row) =>
      toSavedSearch(row, scope),
    );
  }
}

function toSavedSearch(
  row: typeof savedSearches.$inferSelect,
  scope: SavedConditionScope,
): SavedSearch {
  const raw = JSON.parse(row.criteria) as RestaurantSearchCriteria | CandidateFilter;
  return {
    id: row.id,
    kind: row.kind as SavedSearch["kind"],
    name: row.name ?? undefined,
    criteria:
      scope === "decision"
        ? normalizeCandidateFilter(raw as CandidateFilter)
        : normalizeCriteria(raw as RestaurantSearchCriteria),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function decisionCriteriaKey(criteria: CandidateFilter): string {
  return `${DECISION_CRITERIA_KEY_PREFIX}${candidateFilterKey(criteria)}`;
}

function matchesScope(criteriaKeyValue: string, scope: SavedConditionScope): boolean {
  const isDecision = criteriaKeyValue.startsWith(DECISION_CRITERIA_KEY_PREFIX);
  return scope === "decision" ? isDecision : !isDecision;
}
