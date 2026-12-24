import { normalizeCandidateFilter } from "./candidateFilterCriteria";
import { listCriteriaParts, type AnyCriteria, type CriteriaLookups } from "./criteriaParts";
import { resolveDraw, type DrawSettings } from "./drawMethod";
import type { CandidateFilter, RestaurantSearchCriteria } from "./models";
import { describeCriteria, normalizeCriteria } from "./searchCriteria";

/**
 * ホームのショートカット (docs/specs/follow-up/registration-and-search.md UX03)。
 * 条件は作ったときの写しで持ち、元の履歴やお気に入り条件を消しても変わらない。
 */
export interface Shortcut {
  id: string;
  version: 1;
  name: string;
  /** 探すの条件の形で持つ。ガチャで使うときは toCandidateFilter で読み替える。 */
  criteria: RestaurantSearchCriteria;
  target: "list" | "gacha";
  /** target が gacha のときの件数と選び方。 */
  draw?: DrawSettings;
}

/** 探すの条件と決定モードの条件を、同じ形にそろえる。 */
export function toSearchCriteria({ hallOfFame, ...criteria }: AnyCriteria): RestaurantSearchCriteria {
  return normalizeCriteria({
    ...criteria,
    hallOfFameOnly: criteria.hallOfFameOnly || hallOfFame || undefined,
  });
}

/** 決定モードの条件に読み替える。検索する文字は店の範囲として渡すので、ここには含めない。 */
export function toCandidateFilter({
  hallOfFameOnly,
  ...criteria
}: RestaurantSearchCriteria): CandidateFilter {
  return normalizeCandidateFilter({ ...criteria, hallOfFame: hallOfFameOnly });
}

export function describeShortcut(shortcut: Shortcut, lookups: CriteriaLookups): string {
  return describeCriteria(shortcut.criteria, lookups);
}

/** 参照先のラベルが消えたまま実行すると対象が変わるので、直すまで止める。 */
export function shortcutNeedsFix(shortcut: Shortcut, lookups: CriteriaLookups): boolean {
  return listCriteriaParts(shortcut.criteria, lookups).some((part) => part.missing);
}

/** 保存・復元したデータを読む。読めないものは捨てる。 */
export function parseShortcuts(value: unknown): Shortcut[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Shortcut[] => {
    if (typeof item !== "object" || item === null) return [];
    const { id, version, name, criteria, target, draw } = item as Partial<Shortcut>;
    if (typeof id !== "string" || version !== 1 || typeof name !== "string" || !name.trim()) {
      return [];
    }
    if (typeof criteria !== "object" || criteria === null) return [];
    const base = { id, version, name: name.trim(), criteria: normalizeCriteria(criteria) };
    return target === "gacha"
      ? [{ ...base, target, draw: resolveDraw(draw ?? {}) }]
      : [{ ...base, target: "list" }];
  });
}
