import { normalizeCandidateFilter } from "./candidateFilterCriteria";
import { listCriteriaParts, type CriteriaLookups } from "./criteriaParts";
import type { CandidateFilter } from "./models";

/**
 * スマートリストの条件 (docs/specs/follow-up/pins-and-personalization.md PLUS01)。
 * 決定モードの条件に、日付の経過を足したもの。リストそのものは条件に含めない。
 */
export interface SmartCriteria extends CandidateFilter {
  /** 店名などに含まれる文字。範囲は探すタブと同じ。 */
  nameQuery?: string;
  searchScope?: "all";
  /** 保存した日からの経過が、この日数以上。 */
  savedDaysMin?: number;
  /** 最後に行った日からの経過が、この日数以上。未訪問と日付の分からない店は含まない。 */
  lastVisitDaysMin?: number;
  /** 端末の暦で、今月に保存した店。 */
  savedThisMonth?: boolean;
}

export interface SmartList {
  criteria: SmartCriteria;
  /** 新しい版で作られたなど、条件を読めない。対象を広げず、0件にして直してもらう。 */
  unreadable?: true;
}

const RULE_VERSION = 1;

export const ELAPSED_DAY_OPTIONS = [30, 90, 180, 365] as const;

function normalizeDays(days: unknown): number | undefined {
  return typeof days === "number" && Number.isInteger(days) && days > 0 ? days : undefined;
}

export function normalizeSmartCriteria(criteria: SmartCriteria): SmartCriteria {
  const next: SmartCriteria = normalizeCandidateFilter(criteria);
  const nameQuery = criteria.nameQuery?.trim();
  if (nameQuery) {
    next.nameQuery = nameQuery;
    if (criteria.searchScope === "all") next.searchScope = "all";
  }
  const savedDaysMin = normalizeDays(criteria.savedDaysMin);
  const lastVisitDaysMin = normalizeDays(criteria.lastVisitDaysMin);
  if (savedDaysMin) next.savedDaysMin = savedDaysMin;
  if (lastVisitDaysMin) next.lastVisitDaysMin = lastVisitDaysMin;
  if (criteria.savedThisMonth) next.savedThisMonth = true;
  return next;
}

export function serializeSmartRule(criteria: SmartCriteria): string {
  return JSON.stringify({ version: RULE_VERSION, criteria: normalizeSmartCriteria(criteria) });
}

export function parseSmartRule(text: string): SmartList {
  try {
    const rule: unknown = JSON.parse(text);
    if (typeof rule === "object" && rule !== null && "criteria" in rule && "version" in rule) {
      const { version, criteria } = rule;
      if (version === RULE_VERSION && typeof criteria === "object" && criteria !== null) {
        return { criteria: normalizeSmartCriteria(criteria as SmartCriteria) };
      }
    }
  } catch {
    // 下で「読めない」として返す。
  }
  return { criteria: {}, unreadable: true };
}

export function describeSmartCriteria(criteria: SmartCriteria, lookups: CriteriaLookups): string {
  const { nameQuery, ...rest } = normalizeSmartCriteria(criteria);
  const parts = listCriteriaParts(rest, lookups).map((part) => part.label);
  return [...(nameQuery ? [`「${nameQuery}」`] : []), ...parts].join(" / ");
}

/** 参照先のラベルが消えているか、条件を読めないリスト。対象は0件で止まる。 */
export function smartListNeedsFix(smart: SmartList, lookups: CriteriaLookups): boolean {
  return !!smart.unreadable || listCriteriaParts(smart.criteria, lookups).some((p) => p.missing);
}

/** 訪問済みを除きながら最後の訪問を条件にすると、どの店も当てはまらない。 */
export function smartCriteriaConflict(criteria: SmartCriteria): string | undefined {
  if (criteria.excludeVisited && criteria.lastVisitDaysMin) {
    return "「訪問済みを除く」と「最後に行ってから」は同時に満たせません";
  }
  if (criteria.savedThisMonth && (criteria.savedDaysMin ?? 0) > 31) {
    return "「今月保存した」と「保存してから」は同時に満たせません";
  }
  return undefined;
}
