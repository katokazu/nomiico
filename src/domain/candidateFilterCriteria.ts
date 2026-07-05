import type { CandidateFilter, Tag } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";

/** 決定モードの候補条件を履歴/お気に入り保存用に正準化する。 */
export function normalizeCandidateFilter(filter: CandidateFilter): CandidateFilter {
  const normalized: CandidateFilter = {};
  if (filter.area) normalized.area = filter.area;
  if (filter.genre) normalized.genre = filter.genre;
  if (filter.people !== undefined) normalized.people = filter.people;
  if (filter.scene) normalized.scene = filter.scene;
  if (filter.budgetMax !== undefined) normalized.budgetMax = filter.budgetMax;
  if (filter.tagIds && filter.tagIds.length > 0) {
    normalized.tagIds = [...new Set(filter.tagIds)].sort();
  }
  if (filter.visitedOnly) {
    normalized.visitedOnly = true;
  } else if (filter.excludeVisited) {
    normalized.excludeVisited = true;
  }
  if (filter.hallOfFame) normalized.hallOfFame = true;
  if (filter.desireLevelMin !== undefined) normalized.desireLevelMin = filter.desireLevelMin;
  if (filter.desireLevelMax !== undefined) normalized.desireLevelMax = filter.desireLevelMax;
  if (filter.favoriteLevelMin !== undefined) normalized.favoriteLevelMin = filter.favoriteLevelMin;
  if (filter.favoriteLevelMax !== undefined) normalized.favoriteLevelMax = filter.favoriteLevelMax;
  if (filter.personalRatingMin !== undefined) {
    normalized.personalRatingMin = filter.personalRatingMin;
  }
  if (filter.personalRatingMax !== undefined) {
    normalized.personalRatingMax = filter.personalRatingMax;
  }
  return normalized;
}

export function isEmptyCandidateFilter(filter: CandidateFilter): boolean {
  return Object.keys(normalizeCandidateFilter(filter)).length === 0;
}

/** 履歴の重複判定キー。キー順を固定するためnormalizeCandidateFilterの挿入順に依存する。 */
export function candidateFilterKey(filter: CandidateFilter): string {
  return JSON.stringify(normalizeCandidateFilter(filter));
}

/** 決定条件の表示ラベル。タグ名は現在のタグ一覧から引く(削除済みタグは無視)。 */
export function describeCandidateFilter(filter: CandidateFilter, tags: Tag[]): string {
  const normalized = normalizeCandidateFilter(filter);
  const parts: string[] = [];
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
  if (normalized.hallOfFame) parts.push("殿堂入り");
  pushRange(parts, "行きたい度", normalized.desireLevelMin, normalized.desireLevelMax);
  pushRange(parts, "お気に入り度", normalized.favoriteLevelMin, normalized.favoriteLevelMax);
  pushRange(parts, "個人的評価", normalized.personalRatingMin, normalized.personalRatingMax);
  return parts.length > 0 ? parts.join(" / ") : "条件なし";
}

function pushRange(
  parts: string[],
  label: string,
  min: number | undefined,
  max: number | undefined,
) {
  if (min === undefined && max === undefined) {
    return;
  }
  parts.push(`${label}${min ?? 0}〜${max ?? 5}`);
}
