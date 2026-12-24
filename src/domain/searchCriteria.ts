import { copyLabelCriteria, listCriteriaParts, type CriteriaLookups } from "@/domain/criteriaParts";
import type { RestaurantSearchCriteria } from "@/domain/models";
import { copyRatingRanges } from "@/domain/ratingRange";

/**
 * 探すタブの検索条件の正準化と表示 (docs/specs/search-tab.md)。
 *
 * 履歴の重複判定は「正準化した条件のJSON文字列」で行うため、
 * 空文字や空配列を落とし、tagIdsをソートしてから比較・保存する。
 */

export function normalizeCriteria(criteria: RestaurantSearchCriteria): RestaurantSearchCriteria {
  const normalized: RestaurantSearchCriteria = {};
  const nameQuery = criteria.nameQuery?.trim();
  if (nameQuery) {
    normalized.nameQuery = nameQuery;
    // 範囲はキーワードがあるときだけ意味を持つ。未指定(過去の条件)は店名のみ。
    if (criteria.searchScope === "all") normalized.searchScope = "all";
  }
  if (criteria.areaIds && criteria.areaIds.length > 0) {
    normalized.areaIds = [...new Set(criteria.areaIds)].sort();
  }
  if (criteria.genreIds && criteria.genreIds.length > 0) {
    normalized.genreIds = [...new Set(criteria.genreIds)].sort();
  }
  if (criteria.budgetMax !== undefined) {
    normalized.budgetMax = criteria.budgetMax;
    if (criteria.excludeUnknownBudget) normalized.excludeUnknownBudget = true;
  }
  if (criteria.tagIds && criteria.tagIds.length > 0) {
    normalized.tagIds = [...new Set(criteria.tagIds)].sort();
  }
  if (criteria.visitedOnly) {
    normalized.visitedOnly = true;
  } else if (criteria.excludeVisited) {
    normalized.excludeVisited = true;
  }
  if (criteria.hallOfFameOnly) normalized.hallOfFameOnly = true;
  if (criteria.favoriteOnly) normalized.favoriteOnly = true;
  if (criteria.recentVisitDays && !criteria.excludeVisited) {
    normalized.recentVisitDays = criteria.recentVisitDays;
  }
  copyRatingRanges(criteria, normalized);
  copyLabelCriteria(criteria, normalized);
  return normalized;
}

export function isEmptyCriteria(criteria: RestaurantSearchCriteria): boolean {
  return Object.keys(normalizeCriteria(criteria)).length === 0;
}

/** 履歴の重複判定キー。キー順を固定するためnormalizeCriteriaの挿入順に依存する。 */
export function criteriaKey(criteria: RestaurantSearchCriteria): string {
  return JSON.stringify(normalizeCriteria(criteria));
}

/** 履歴/お気に入りの表示ラベル。タグ/ジャンル/エリア名は現在の一覧から引く。 */
export function describeCriteria(
  criteria: RestaurantSearchCriteria,
  lookups: CriteriaLookups,
): string {
  const normalized = normalizeCriteria(criteria);
  const parts = listCriteriaParts(normalized, lookups).map((part) => part.label);
  if (normalized.nameQuery) {
    parts.unshift(
      normalized.searchScope === "all"
        ? `すべての項目「${normalized.nameQuery}」`
        : `「${normalized.nameQuery}」`,
    );
  }
  return parts.length > 0 ? parts.join(" / ") : "条件なし";
}
