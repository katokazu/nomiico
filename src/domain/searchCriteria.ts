import type { Area, Genre, RestaurantSearchCriteria, Tag } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { copyRatingRanges, describeRatingRanges } from "@/domain/ratingRange";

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
  copyRatingRanges(criteria, normalized);
  return normalized;
}

export function isEmptyCriteria(criteria: RestaurantSearchCriteria): boolean {
  return Object.keys(normalizeCriteria(criteria)).length === 0;
}

/** 履歴の重複判定キー。キー順を固定するためnormalizeCriteriaの挿入順に依存する。 */
export function criteriaKey(criteria: RestaurantSearchCriteria): string {
  return JSON.stringify(normalizeCriteria(criteria));
}

/** 履歴/お気に入りの表示ラベル。タグ/ジャンル/エリア名は現在の一覧から引く(削除済みは無視)。 */
export function describeCriteria(
  criteria: RestaurantSearchCriteria,
  lookups: { tags: Tag[]; genres: Genre[]; areas: Area[] },
): string {
  const normalized = normalizeCriteria(criteria);
  const { tags, genres, areas } = lookups;
  const parts: string[] = [];
  if (normalized.nameQuery) {
    parts.push(
      normalized.searchScope === "all"
        ? `すべての項目「${normalized.nameQuery}」`
        : `「${normalized.nameQuery}」`,
    );
  }
  if (normalized.genreIds) {
    parts.push(
      ...normalized.genreIds
        .map((id) => genres.find((g) => g.id === id)?.name)
        .filter((n): n is string => !!n),
    );
  }
  if (normalized.areaIds) {
    parts.push(
      ...normalized.areaIds
        .map((id) => areas.find((a) => a.id === id)?.name)
        .filter((n): n is string => !!n),
    );
  }
  if (normalized.tagIds) {
    const names = normalized.tagIds
      .map((tagId) => tags.find((tag) => tag.id === tagId)?.name)
      .filter((name): name is string => !!name);
    parts.push(...names);
  }
  if (normalized.budgetMax !== undefined) {
    const option = BUDGET_FILTER_OPTIONS.find((o) => o.max === normalized.budgetMax);
    parts.push(option?.label ?? `〜${normalized.budgetMax}円`);
    if (normalized.excludeUnknownBudget) parts.push("予算未設定を除く");
  }
  if (normalized.excludeVisited) parts.push("訪問済みを除く");
  if (normalized.visitedOnly) parts.push("訪問済みのみ");
  if (normalized.hallOfFameOnly) parts.push("殿堂入り");
  if (normalized.favoriteOnly) parts.push("お気に入り");
  describeRatingRanges(normalized, parts);
  return parts.length > 0 ? parts.join(" / ") : "条件なし";
}
