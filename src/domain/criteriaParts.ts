import type { Area, CandidateFilter, Genre, RestaurantSearchCriteria, Tag } from "@/domain/models";
import { NORMAL_PIN_ID, type PinType } from "@/domain/pins";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { RATING_RANGE_ENTRIES } from "@/domain/ratingRange";
import type { SmartCriteria } from "@/domain/smartList";

/**
 * 検索条件と決定条件の表示・解除・緩和・参照の付け替え
 * (docs/specs/follow-up/registration-and-search.md UX05・UX06・UX07・QUICK06)。
 * 探すと決定モードで、同じ条件が同じ言葉になるように1か所で扱う。
 */
export type AnyCriteria = RestaurantSearchCriteria & CandidateFilter & SmartCriteria;

/** 名前の表示に使う、いまある一覧。読み込み中の項目は undefined にする。 */
export interface CriteriaLookups {
  tags?: Pick<Tag, "id" | "name">[];
  genres?: Pick<Genre, "id" | "name">[];
  areas?: Pick<Area, "id" | "name">[];
  pins?: Pick<PinType, "id" | "name">[];
}

export type LabelKind = "genre" | "area" | "tag" | "pin";

type LabelKey = "genreIds" | "areaIds" | "tagIds" | "excludeGenreIds" | "excludeTagIds" | "pinIds";

/** 正準化した条件の追加キー。保存済みの条件のキーを変えないため、順序を変えないこと。 */
const LABEL_KEYS: { key: LabelKey; kind: LabelKind; exclude?: true }[] = [
  { key: "genreIds", kind: "genre" },
  { key: "areaIds", kind: "area" },
  { key: "tagIds", kind: "tag" },
  { key: "excludeGenreIds", kind: "genre", exclude: true },
  { key: "excludeTagIds", kind: "tag", exclude: true },
  { key: "pinIds", kind: "pin" },
];

const LOOKUP_KEYS = { genre: "genres", area: "areas", tag: "tags", pin: "pins" } as const;

/** 削除したラベルが条件に残っていても、見えないまま絞り込まず、外せるようにする。 */
export const DELETED_LABEL = "削除したラベル";

/** 除外・一致方法・ピンを正準化して写す。どちらの条件でも最後に足し、過去の条件のキーを保つ。 */
export function copyLabelCriteria(source: AnyCriteria, target: AnyCriteria): void {
  for (const key of ["excludeGenreIds", "excludeTagIds", "pinIds"] as const) {
    const ids = source[key];
    if (Array.isArray(ids) && ids.length > 0) target[key] = [...new Set(ids)].sort();
  }
  // 1つだけなら、いずれか一致と同じ意味になる。
  if (source.tagMatch === "all" && (target.tagIds?.length ?? 0) > 1) target.tagMatch = "all";
}

export interface CriteriaPart {
  key: string;
  label: string;
  /** 参照先のラベルが消えている。 */
  missing?: true;
  /** この条件だけを外した条件。 */
  removed: AnyCriteria;
}

function omit(criteria: AnyCriteria, ...keys: (keyof AnyCriteria)[]): AnyCriteria {
  const next = { ...criteria };
  for (const key of keys) delete next[key];
  return next;
}

/** 条件を、1つずつ外せる断片に分ける。店名のキーワードは含めない。 */
export function listCriteriaParts(criteria: AnyCriteria, lookups: CriteriaLookups): CriteriaPart[] {
  const parts: CriteriaPart[] = [];
  for (const { key, kind, exclude } of LABEL_KEYS) {
    const known = lookups[LOOKUP_KEYS[kind]];
    for (const id of criteria[key] ?? []) {
      const name =
        kind === "pin" && id === NORMAL_PIN_ID
          ? "通常ピン"
          : known?.find((item) => item.id === id)?.name;
      const rest = criteria[key]!.filter((other) => other !== id);
      const label = name ? (kind === "pin" ? `ピン「${name}」` : name) : DELETED_LABEL;
      parts.push({
        key: `${key}-${id}`,
        label: exclude ? `除外「${label}」` : label,
        ...(known && !name && { missing: true as const }),
        removed: { ...criteria, [key]: rest.length > 0 ? rest : undefined },
      });
    }
    if (key === "tagIds" && criteria.tagMatch === "all") {
      parts.push({
        key: "tagMatch",
        label: "タグはすべて一致",
        removed: omit(criteria, "tagMatch"),
      });
    }
  }
  if (criteria.budgetMax !== undefined) {
    const option = BUDGET_FILTER_OPTIONS.find((item) => item.max === criteria.budgetMax);
    parts.push({
      key: "budget",
      label: option?.label ?? `〜${criteria.budgetMax}円`,
      removed: omit(criteria, "budgetMax", "excludeUnknownBudget"),
    });
    if (criteria.excludeUnknownBudget) {
      parts.push({
        key: "excludeUnknownBudget",
        label: "予算未設定を除く",
        removed: omit(criteria, "excludeUnknownBudget"),
      });
    }
  }
  const flags = [
    ["excludeVisited", "訪問済みを除く"],
    ["visitedOnly", "訪問済みのみ"],
    ["recentVisitDays", `${criteria.recentVisitDays}日以内に行った店を除く`],
    ["savedDaysMin", `保存してから${criteria.savedDaysMin}日以上`],
    ["lastVisitDaysMin", `最後に行ってから${criteria.lastVisitDaysMin}日以上`],
    ["savedThisMonth", "今月保存した"],
    ["hallOfFame", "殿堂入り"],
    ["hallOfFameOnly", "殿堂入り"],
    ["favoriteOnly", "お気に入り"],
  ] as const;
  for (const [key, label] of flags) {
    if (criteria[key]) parts.push({ key, label, removed: omit(criteria, key) });
  }
  for (const { label, minKey, maxKey } of RATING_RANGE_ENTRIES) {
    const [min, max] = [criteria[minKey], criteria[maxKey]];
    if (min === undefined && max === undefined) continue;
    parts.push({
      key: minKey,
      label: `${label}${min ?? 0}〜${max ?? 5}`,
      removed: omit(criteria, minKey, maxKey),
    });
  }
  return parts;
}

/** 0件のときに、まとめて1つ外してみる単位 (QUICK06)。 */
const RELAX_GROUPS: { label: string; keys: (keyof AnyCriteria)[] }[] = [
  { label: "キーワード", keys: ["nameQuery", "searchScope"] },
  { label: "エリア", keys: ["areaIds"] },
  { label: "ジャンル", keys: ["genreIds"] },
  { label: "除外したジャンル", keys: ["excludeGenreIds"] },
  { label: "予算", keys: ["budgetMax", "excludeUnknownBudget"] },
  { label: "シーン/タグ", keys: ["tagIds", "tagMatch"] },
  { label: "除外したタグ", keys: ["excludeTagIds"] },
  { label: "ピン", keys: ["pinIds"] },
  { label: "殿堂入り", keys: ["hallOfFame", "hallOfFameOnly"] },
  { label: "お気に入り", keys: ["favoriteOnly"] },
  { label: "訪問済みを除く", keys: ["excludeVisited"] },
  { label: "訪問済みのみ", keys: ["visitedOnly"] },
  { label: "最近行った店を除く", keys: ["recentVisitDays"] },
  { label: "行きたい度", keys: ["desireLevelMin", "desireLevelMax"] },
  { label: "個人的評価", keys: ["personalRatingMin", "personalRatingMax"] },
];

export interface RelaxSuggestion<T> {
  label: string;
  count: number;
  next: T;
}

/** 条件を1つだけ外したときの件数を実データで数え、1件以上になるものを多い順に返す。 */
export async function suggestRelaxations<T extends RestaurantSearchCriteria | CandidateFilter>(
  criteria: T,
  count: (criteria: T) => Promise<number>,
): Promise<RelaxSuggestion<T>[]> {
  const source = criteria as AnyCriteria;
  const suggestions: RelaxSuggestion<T>[] = [];
  for (const { label, keys } of RELAX_GROUPS) {
    if (!keys.some((key) => source[key] !== undefined && source[key] !== false)) continue;
    const next = omit(source, ...keys) as T;
    const found = await count(next);
    if (found > 0) suggestions.push({ label, count: found, next });
  }
  return suggestions.sort((a, b) => b.count - a.count);
}

/** 条件が参照しているラベル。通常ピンは、どの端末でも同じ意味なので含めない。 */
export function listCriteriaLabels(criteria: AnyCriteria): { kind: LabelKind; id: string }[] {
  return LABEL_KEYS.flatMap(({ key, kind }) =>
    (criteria[key] ?? []).filter((id) => id !== NORMAL_PIN_ID).map((id) => ({ kind, id })),
  );
}

export function criteriaUses(criteria: AnyCriteria, kind: LabelKind, id: string): boolean {
  return LABEL_KEYS.some((entry) => entry.kind === kind && criteria[entry.key]?.includes(id));
}

/**
 * ラベルの統合で参照を付け替える。含むと除外に同じラベルが入ってしまうときは conflict を返し、
 * どちらかを直すまで確定させない。
 */
export function replaceCriteriaLabel<T extends AnyCriteria>(
  criteria: T,
  kind: LabelKind,
  from: string,
  to: string,
  /** 衝突したときに残すほう。もう片方からこのラベルだけを外す。 */
  keep?: "include" | "exclude",
): { criteria: T; conflict: boolean } {
  const next: AnyCriteria = { ...criteria };
  for (const entry of LABEL_KEYS) {
    const ids = next[entry.key];
    if (entry.kind !== kind || !ids?.includes(from)) continue;
    next[entry.key] = [...new Set(ids.map((id) => (id === from ? to : id)))].sort();
  }
  const conflicting = LABEL_KEYS.filter(
    (entry) => entry.kind === kind && next[entry.key]?.includes(to),
  );
  if (keep && conflicting.length > 1) {
    for (const entry of conflicting) {
      if ((keep === "include") === !entry.exclude) continue;
      const rest = next[entry.key]!.filter((id) => id !== to);
      if (rest.length > 0) next[entry.key] = rest;
      else delete next[entry.key];
    }
  }
  if (next.tagMatch && (next.tagIds?.length ?? 0) < 2) delete next.tagMatch;
  const both = (include?: string[], exclude?: string[]) =>
    !!include?.some((id) => exclude?.includes(id));
  return {
    criteria: next as T,
    conflict: both(next.genreIds, next.excludeGenreIds) || both(next.tagIds, next.excludeTagIds),
  };
}

/** 参照先の ID を、復元先の ID へ置き換える。対応が無いものは元のまま残し、「要修正」にする。 */
export function mapCriteriaLabels<T extends AnyCriteria>(
  criteria: T,
  mapId: (kind: LabelKind, id: string) => string | undefined,
): T {
  const next: AnyCriteria = { ...criteria };
  for (const { key, kind } of LABEL_KEYS) {
    const ids = next[key];
    if (Array.isArray(ids)) next[key] = ids.map((id) => mapId(kind, id) ?? id);
  }
  return next as T;
}
