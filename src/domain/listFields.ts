import type { AppPreferences } from "./models";

/** 一覧の行に出す項目 (docs/specs/follow-up/registration-and-search.md UX04)。店名と操作は常に出す。 */
export const LIST_FIELDS = [
  { id: "photo", label: "写真" },
  { id: "areas", label: "エリア" },
  { id: "genres", label: "ジャンル" },
  { id: "desireLevel", label: "行きたい度" },
  { id: "personalRating", label: "個人的評価" },
  { id: "visitCount", label: "訪問回数" },
  { id: "budget", label: "予算" },
  { id: "memo", label: "メモ1行" },
  { id: "createdAt", label: "登録日" },
  { id: "lastVisitedAt", label: "最終訪問日" },
  { id: "pins", label: "ピン" },
] as const;

export type ListField = (typeof LIST_FIELDS)[number]["id"];

/** これまでの一覧と同じ見え方。 */
export const DEFAULT_LIST_FIELDS: ListField[] = [
  "photo",
  "areas",
  "genres",
  "desireLevel",
  "personalRating",
  "createdAt",
  "pins",
];

export function resolveListFields(saved: AppPreferences["listFields"]): ReadonlySet<ListField> {
  return new Set(saved ?? DEFAULT_LIST_FIELDS);
}
