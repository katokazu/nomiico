import type { RestaurantSearchCriteria, Tag } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";

/**
 * 探すタブの検索条件の正準化と表示 (docs/specs/search-tab.md)。
 *
 * 履歴の重複判定は「正準化した条件のJSON文字列」で行うため、
 * 空文字や空配列を落とし、tagIdsをソートしてから比較・保存する。
 */

export function normalizeCriteria(criteria: RestaurantSearchCriteria): RestaurantSearchCriteria {
  const normalized: RestaurantSearchCriteria = {};
  const nameQuery = criteria.nameQuery?.trim();
  if (nameQuery) normalized.nameQuery = nameQuery;
  if (criteria.area) normalized.area = criteria.area;
  if (criteria.genre) normalized.genre = criteria.genre;
  if (criteria.budgetMax !== undefined) normalized.budgetMax = criteria.budgetMax;
  if (criteria.tagIds && criteria.tagIds.length > 0) {
    normalized.tagIds = [...new Set(criteria.tagIds)].sort();
  }
  if (criteria.visitedOnly) {
    normalized.visitedOnly = true;
  } else if (criteria.excludeVisited) {
    normalized.excludeVisited = true;
  }
  if (criteria.hallOfFameOnly) normalized.hallOfFameOnly = true;
  return normalized;
}

export function isEmptyCriteria(criteria: RestaurantSearchCriteria): boolean {
  return Object.keys(normalizeCriteria(criteria)).length === 0;
}

/** 履歴の重複判定キー。キー順を固定するためnormalizeCriteriaの挿入順に依存する。 */
export function criteriaKey(criteria: RestaurantSearchCriteria): string {
  return JSON.stringify(normalizeCriteria(criteria));
}

/** 履歴/お気に入りの表示ラベル。タグ名は現在のタグ一覧から引く(削除済みタグは無視)。 */
export function describeCriteria(criteria: RestaurantSearchCriteria, tags: Tag[]): string {
  const normalized = normalizeCriteria(criteria);
  const parts: string[] = [];
  if (normalized.nameQuery) parts.push(`「${normalized.nameQuery}」`);
  if (normalized.genre) parts.push(normalized.genre);
  if (normalized.area) parts.push(normalized.area);
  if (normalized.tagIds) {
    const names = normalized.tagIds
      .map((tagId) => tags.find((tag) => tag.id === tagId)?.name)
      .filter((name): name is string => !!name);
    parts.push(...names);
  }
  if (normalized.budgetMax !== undefined) {
    const option = BUDGET_FILTER_OPTIONS.find((o) => o.max === normalized.budgetMax);
    parts.push(option?.label ?? `〜${normalized.budgetMax}円`);
  }
  if (normalized.excludeVisited) parts.push("訪問済みを除く");
  if (normalized.visitedOnly) parts.push("訪問済みのみ");
  if (normalized.hallOfFameOnly) parts.push("殿堂入り");
  return parts.length > 0 ? parts.join(" / ") : "条件なし";
}
