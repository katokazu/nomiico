import type { Area, CandidateFilter, Genre, Tag } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { copyRatingRanges, describeRatingRanges } from "@/domain/ratingRange";

/** 最近行った店の除外で選べる日数 (docs/specs/choice-and-visit.md G9)。 */
export const RECENT_VISIT_DAY_OPTIONS = [7, 30, 90] as const;

function isRecentVisitDays(days: number | undefined): boolean {
  return RECENT_VISIT_DAY_OPTIONS.some((option) => option === days);
}

/** 決定モードの候補条件を履歴/お気に入り保存用に正準化する。 */
export function normalizeCandidateFilter(filter: CandidateFilter): CandidateFilter {
  const normalized: CandidateFilter = {};
  if (filter.areaIds && filter.areaIds.length > 0) {
    normalized.areaIds = [...new Set(filter.areaIds)].sort();
  }
  if (filter.genreIds && filter.genreIds.length > 0) {
    normalized.genreIds = [...new Set(filter.genreIds)].sort();
  }
  if (filter.people !== undefined) normalized.people = filter.people;
  if (filter.scene) normalized.scene = filter.scene;
  if (filter.budgetMax !== undefined) {
    normalized.budgetMax = filter.budgetMax;
    // 上限が無ければ意味を持たない。残すと条件が無いのに「条件あり」に見える。
    if (filter.excludeUnknownBudget) normalized.excludeUnknownBudget = true;
  }
  if (filter.tagIds && filter.tagIds.length > 0) {
    normalized.tagIds = [...new Set(filter.tagIds)].sort();
  }
  if (filter.visitedOnly) {
    normalized.visitedOnly = true;
  } else if (filter.excludeVisited) {
    normalized.excludeVisited = true;
  }
  // 「訪問済みを除く」は最近行った店の除外を含むので重ねて持たない。
  if (!normalized.excludeVisited && isRecentVisitDays(filter.recentVisitDays)) {
    normalized.recentVisitDays = filter.recentVisitDays;
  }
  if (filter.hallOfFame) normalized.hallOfFame = true;
  if (filter.favoriteOnly) normalized.favoriteOnly = true;
  copyRatingRanges(filter, normalized);
  return normalized;
}

/**
 * 画面遷移パラメータ(JSON文字列)から候補条件を復元する。
 * 壊れた値・想定外の型は「条件なし」として扱い、遷移自体は成立させる。
 * 未知のキーはnormalizeCandidateFilterが落とすため、そのまま条件として渡らない。
 */
export function parseCandidateFilterParam(raw: string | undefined): CandidateFilter {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return normalizeCandidateFilter(parsed as CandidateFilter);
  } catch {
    return {};
  }
}

export function isEmptyCandidateFilter(filter: CandidateFilter): boolean {
  return Object.keys(normalizeCandidateFilter(filter)).length === 0;
}

/** 履歴の重複判定キー。キー順を固定するためnormalizeCandidateFilterの挿入順に依存する。 */
export function candidateFilterKey(filter: CandidateFilter): string {
  return JSON.stringify(normalizeCandidateFilter(filter));
}

/** 決定条件の表示ラベル。タグ/ジャンル/エリア名は現在の一覧から引く(削除済みは無視)。 */
export function describeCandidateFilter(
  filter: CandidateFilter,
  lookups: { tags: Tag[]; genres: Genre[]; areas: Area[] },
): string {
  const normalized = normalizeCandidateFilter(filter);
  const { tags, genres, areas } = lookups;
  const parts: string[] = [];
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
  if (normalized.recentVisitDays !== undefined) {
    parts.push(`${normalized.recentVisitDays}日以内に行った店を除く`);
  }
  if (normalized.hallOfFame) parts.push("殿堂入り");
  if (normalized.favoriteOnly) parts.push("お気に入り");
  describeRatingRanges(normalized, parts);
  return parts.length > 0 ? parts.join(" / ") : "条件なし";
}
