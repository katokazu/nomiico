import type { AppPreferences, DraftLabel } from "./models";
import { DEFAULT_DESIRE_LEVEL, type FormLabels, type RestaurantFormValues } from "./restaurantForm";

/**
 * 登録フォームの並び・初期値・テンプレート
 * (docs/specs/follow-up/registration-and-search.md UX01・UX02)。
 */
export const FORM_SECTIONS = [
  { id: "photos", label: "写真" },
  { id: "name", label: "店名" },
  { id: "nickname", label: "愛称・絵文字" },
  { id: "address", label: "住所" },
  { id: "urls", label: "URL" },
  { id: "phone", label: "電話番号" },
  { id: "desireLevel", label: "行きたい度" },
  { id: "personalRating", label: "個人的評価" },
  { id: "status", label: "殿堂入り・お気に入り・訪問済み" },
  { id: "genres", label: "ジャンル" },
  { id: "areas", label: "エリア" },
  { id: "budget", label: "予算" },
  { id: "scenes", label: "シーン" },
  { id: "memo", label: "メモ" },
  { id: "tags", label: "タグ" },
  { id: "lists", label: "リスト" },
] as const;

export type FormSectionId = (typeof FORM_SECTIONS)[number]["id"];
/** open=そのまま表示、folded=「詳しい項目」にまとめる、hidden=「すべて表示」まで出さない。 */
export type FormSectionMode = "open" | "folded" | "hidden";
export interface FormSection {
  id: FormSectionId;
  mode: FormSectionMode;
}

/** 店名が無いと登録できないので、隠せない。 */
export const REQUIRED_SECTION: FormSectionId = "name";

export const DEFAULT_FORM_LAYOUT: FormSection[] = FORM_SECTIONS.map(({ id }) => ({
  id,
  mode: id === "nickname" ? "folded" : "open",
}));

export function formSectionLabel(id: FormSectionId): string {
  return FORM_SECTIONS.find((section) => section.id === id)!.label;
}

/** 保存した並びを、いまの項目に合わせる。増えた項目は標準の位置に入れ、消えた項目は捨てる。 */
export function resolveFormLayout(saved: AppPreferences["formLayout"]): FormSection[] {
  if (!saved) return DEFAULT_FORM_LAYOUT;
  const seen = new Set<string>();
  const layout = saved.filter(
    ({ id }) => FORM_SECTIONS.some((section) => section.id === id) && !seen.has(id) && seen.add(id),
  );
  DEFAULT_FORM_LAYOUT.forEach((section, index) => {
    if (!seen.has(section.id)) layout.splice(Math.min(index, layout.length), 0, section);
  });
  return layout.map((section) =>
    section.id === REQUIRED_SECTION ? { ...section, mode: "open" } : section,
  );
}

/** 用途ごとに使い回す値。店に固有の写真・URL・店名・住所は持たない。 */
export interface FormPreset {
  desireLevel?: number;
  priceRange?: string;
  memo?: string;
  genres?: DraftLabel[];
  areas?: DraftLabel[];
  tags?: DraftLabel[];
  lists?: DraftLabel[];
}

export interface FormTemplate {
  id: string;
  name: string;
  preset: FormPreset;
}

export type PresetKey = keyof FormPreset;

export const PRESET_LABELS: Record<PresetKey, string> = {
  desireLevel: "行きたい度",
  priceRange: "予算",
  memo: "メモ",
  genres: "ジャンル",
  areas: "エリア",
  tags: "シーン・タグ",
  lists: "リスト",
};

const LABEL_KEYS = {
  genres: "genreIds",
  areas: "areaIds",
  tags: "tagIds",
  lists: "listIds",
} as const;
const PRESET_KEYS = Object.keys(PRESET_LABELS) as PresetKey[];

export function isEmptyPreset(preset: FormPreset | undefined): boolean {
  return !preset || PRESET_KEYS.every((key) => !isSet(preset, key));
}

function isSet(preset: FormPreset, key: PresetKey): boolean {
  const value = preset[key];
  return Array.isArray(value)
    ? value.length > 0
    : typeof value === "string"
      ? !!value.trim()
      : value !== undefined;
}

export interface PresetDiff {
  key: PresetKey;
  label: string;
  /** すでに入力されている内容と違うか。違えば、本人が選んだときだけ置き換える。 */
  conflict: boolean;
  current: string;
  next: string;
  patch: Partial<RestaurantFormValues>;
}

/**
 * テンプレートや初期値を、いまの入力に当てたときの違い。
 * kept は本人が触った項目で、空でも「消した」とみなして自動では埋めない。
 */
export function diffPreset(
  values: RestaurantFormValues,
  preset: FormPreset,
  available: FormLabels,
  kept: ReadonlySet<PresetKey> = new Set(),
): { diffs: PresetDiff[]; missing: string[] } {
  const diffs: PresetDiff[] = [];
  const missing: string[] = [];
  for (const key of PRESET_KEYS) {
    if (!isSet(preset, key)) continue;
    if (key === "genres" || key === "areas" || key === "tags" || key === "lists") {
      const all = available[key];
      const found = preset[key]!.filter((label) => all.some((item) => item.id === label.id));
      missing.push(
        ...preset[key]!.filter((label) => !found.includes(label)).map(({ name }) => name),
      );
      if (found.length === 0) continue;
      const currentIds = values[LABEL_KEYS[key]] ?? [];
      const nextIds = found.map(({ id }) => id);
      if (sameIds(currentIds, nextIds)) continue;
      const names = (ids: string[]) =>
        all
          .filter(({ id }) => ids.includes(id))
          .map(({ name }) => name)
          .join("、");
      diffs.push({
        key,
        label: PRESET_LABELS[key],
        conflict: currentIds.length > 0 || kept.has(key),
        current: names(currentIds),
        next: names(nextIds),
        patch: { [LABEL_KEYS[key]]: nextIds },
      });
      continue;
    }
    const current = values[key];
    const next = preset[key]!;
    if (current === next) continue;
    const blank =
      key === "desireLevel" ? current === DEFAULT_DESIRE_LEVEL : !String(current).trim();
    diffs.push({
      key,
      label: PRESET_LABELS[key],
      conflict: !blank || kept.has(key),
      current: String(current),
      next: String(next),
      patch: { [key]: next },
    });
  }
  return { diffs, missing };
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** 空欄だけを埋める。overwrite に入れた項目は、入力済みでも置き換える。 */
export function applyPreset(
  values: RestaurantFormValues,
  diffs: PresetDiff[],
  overwrite: ReadonlySet<PresetKey> = new Set(),
): RestaurantFormValues {
  return diffs.reduce(
    (next, diff) => (diff.conflict && !overwrite.has(diff.key) ? next : { ...next, ...diff.patch }),
    values,
  );
}

/** 入力中の内容からテンプレートの値を作る。 */
export function presetFromForm(values: RestaurantFormValues, labels: FormLabels): FormPreset {
  const named = (ids: string[] | null, all: DraftLabel[]) => {
    const picked = all.filter(({ id }) => ids?.includes(id)).map(({ id, name }) => ({ id, name }));
    return picked.length > 0 ? picked : undefined;
  };
  return {
    desireLevel: values.desireLevel === DEFAULT_DESIRE_LEVEL ? undefined : values.desireLevel,
    priceRange: values.priceRange || undefined,
    memo: values.memo.trim() || undefined,
    genres: named(values.genreIds, labels.genres),
    areas: named(values.areaIds, labels.areas),
    tags: named(values.tagIds, labels.tags),
    lists: named(values.listIds, labels.lists),
  };
}

/** 項目に値が入っているか。隠した項目・折りたたんだ項目に中身があることを知らせる。 */
export function sectionHasValue(
  id: FormSectionId,
  values: RestaurantFormValues,
  sceneIds: ReadonlySet<string>,
): boolean {
  switch (id) {
    case "photos":
      return values.photos.length > 0;
    case "urls":
      return values.urls.some((url) => url.trim());
    case "nickname":
      return !!values.nickname.trim() || !!values.emoji;
    case "desireLevel":
      return values.desireLevel !== DEFAULT_DESIRE_LEVEL;
    case "personalRating":
      return values.personalRating > 0;
    case "status":
      return values.hallOfFame || values.favorite || values.visited;
    case "genres":
      return values.genreIds.length > 0;
    case "areas":
      return values.areaIds.length > 0;
    case "budget":
      return !!values.priceRange;
    case "scenes":
      return values.tagIds.some((tagId) => sceneIds.has(tagId));
    case "tags":
      return values.tagIds.some((tagId) => !sceneIds.has(tagId));
    case "lists":
      return !!values.listIds?.length;
    default:
      return !!values[id].trim();
  }
}
