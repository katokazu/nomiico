import type { AnyCriteria, LabelKind } from "@/domain/criteriaParts";
import { resolveDraw } from "@/domain/drawMethod";
import {
  isEmptyPreset,
  resolveFormLayout,
  type FormPreset,
  type FormTemplate,
} from "@/domain/formPresets";
import { HANDOFF_FIELDS } from "@/domain/handoff";
import { resolveHomeLayout } from "@/domain/homeLayout";
import { LIST_FIELDS } from "@/domain/listFields";
import type { AppPreferences, DecisionSession, DraftLabel } from "@/domain/models";
import { parseShortcuts } from "@/domain/shortcuts";

/**
 * フルバックアップに入れる、店と記録以外のもの (docs/architecture/data-backup.md)。
 * 条件は ID で参照を持つので、名前を引けるようにラベルの一覧も添える。
 * 復元先に無い項目だけを足し、端末側の設定は上書きしない。
 */
export interface BundleLabel {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  /** タグの種類。 */
  category?: string;
}

/** 端末をまたいで持ち運ぶ設定。バックアップの日時・手渡し中・直前の共有など、端末の状態は含めない。 */
export type PortablePreferences = Pick<
  AppPreferences,
  | "searchSort"
  | "viewMode"
  | "lastGacha"
  | "handoff"
  | "quickPinId"
  | "formLayout"
  | "formDefaults"
  | "formTemplates"
  | "homeLayout"
  | "shortcuts"
  | "listFields"
>;

export interface BundleSetup {
  labels: Record<Exclude<LabelKind, "pin">, BundleLabel[]>;
  /** 手で店を入れるリスト。空のリストも残す。 */
  lists: BundleLabel[];
  smartLists: (Omit<BundleLabel, "id"> & { rule: string })[];
  favorites: { scope: "search" | "decision"; name: string; criteria: AnyCriteria }[];
  preferences: PortablePreferences;
}

/** 決定の記録1件。候補に出した店や参加者ごとの票は含めない。 */
export type BundleDecision = Pick<
  DecisionSession,
  | "mode"
  | "status"
  | "createdAt"
  | "completedAt"
  | "origin"
  | "drawMethod"
  | "drawCount"
  | "participantCount"
  | "undoneAt"
  | "recordPromptDismissedAt"
> & { ref: string; restaurantRef: string; replacesRef?: string; filters?: AnyCriteria };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const count = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
const isDate = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));
const compact = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

const ID_LISTS = ["genreIds", "areaIds", "tagIds", "excludeGenreIds", "excludeTagIds", "pinIds"];
const NUMBERS = [
  "budgetMax",
  "recentVisitDays",
  "savedDaysMin",
  "lastVisitDaysMin",
  "desireLevelMin",
  "desireLevelMax",
  "personalRatingMin",
  "personalRatingMax",
];
const FLAGS = [
  "excludeVisited",
  "visitedOnly",
  "hallOfFame",
  "hallOfFameOnly",
  "favoriteOnly",
  "excludeUnknownBudget",
  "savedThisMonth",
];

/** 条件に使う項目だけを、型の合うときに読む。1つでも読めなければ対象が広がるため、条件ごと捨てる。 */
export function readCriteria(value: unknown): AnyCriteria | undefined {
  if (!isRecord(value)) return undefined;
  const criteria: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const valid =
      (ID_LISTS.includes(key) && Array.isArray(item) && item.every((id) => typeof id === "string")) ||
      (NUMBERS.includes(key) && typeof item === "number" && Number.isFinite(item)) ||
      (FLAGS.includes(key) && typeof item === "boolean") ||
      (key === "nameQuery" && typeof item === "string") ||
      (key === "searchScope" && item === "all") ||
      (key === "tagMatch" && (item === "all" || item === "any"));
    if (!valid) return undefined;
    criteria[key] = item;
  }
  return criteria;
}

function readLabels(value: unknown): BundleLabel[] {
  return records(value).flatMap(({ id, name, icon, color, category }) =>
    text(id) && typeof name === "string" && name.trim()
      ? [
          compact({
            id: id as string,
            name: name.trim(),
            icon: text(icon),
            color: text(color),
            category: text(category),
          }),
        ]
      : [],
  );
}

function readPreset(value: unknown): FormPreset | undefined {
  if (!isRecord(value)) return undefined;
  const labels = (key: string): DraftLabel[] | undefined => {
    const found = readLabels(value[key]).map(({ id, name }) => ({ id, name }));
    return found.length > 0 ? found : undefined;
  };
  const desireLevel = count(value.desireLevel);
  const preset = compact<FormPreset>({
    desireLevel: desireLevel && desireLevel <= 5 ? desireLevel : undefined,
    priceRange: text(value.priceRange),
    memo: text(value.memo),
    genres: labels("genres"),
    areas: labels("areas"),
    tags: labels("tags"),
    lists: labels("lists"),
  });
  return isEmptyPreset(preset) ? undefined : preset;
}

function readPreferences(value: unknown): PortablePreferences {
  if (!isRecord(value)) return {};
  const lastFilter = isRecord(value.lastGacha) ? readCriteria(value.lastGacha.filter) : undefined;
  const templates = records(value.formTemplates).flatMap(({ id, name, preset }): FormTemplate[] => {
    const read = readPreset(preset);
    return text(id) && text(name) && read
      ? [{ id: id as string, name: name as string, preset: read }]
      : [];
  });
  const shortcuts = parseShortcuts(
    records(value.shortcuts).filter((item) => readCriteria(item.criteria)),
  );
  const layout = records(value.formLayout);
  const fields = Array.isArray(value.listFields)
    ? LIST_FIELDS.map(({ id }) => id).filter((id) => (value.listFields as unknown[]).includes(id))
    : undefined;
  const sort = value.searchSort;
  return compact<PortablePreferences>({
    searchSort:
      isRecord(sort) && text(sort.key) && (sort.direction === "asc" || sort.direction === "desc")
        ? (sort as unknown as PortablePreferences["searchSort"])
        : undefined,
    viewMode: text(value.viewMode) as PortablePreferences["viewMode"],
    lastGacha: lastFilter && {
      filter: lastFilter,
      ...resolveDraw(value.lastGacha as Parameters<typeof resolveDraw>[0]),
    },
    handoff: isRecord(value.handoff)
      ? {
          // 読めない指定は、守る側に倒す。
          enabled: value.handoff.enabled !== false,
          show: HANDOFF_FIELDS.filter(
            (field) =>
              isRecord(value.handoff) &&
              Array.isArray(value.handoff.show) &&
              value.handoff.show.includes(field),
          ),
        }
      : undefined,
    quickPinId: text(value.quickPinId),
    formLayout:
      layout.length > 0 && layout.every(({ mode }) => ["open", "folded", "hidden"].includes(mode as string))
        ? resolveFormLayout(layout as unknown as PortablePreferences["formLayout"])
        : undefined,
    formDefaults: readPreset(value.formDefaults),
    formTemplates: templates.length > 0 ? templates : undefined,
    homeLayout: Array.isArray(value.homeLayout) ? resolveHomeLayout(value.homeLayout) : undefined,
    shortcuts: shortcuts.length > 0 ? shortcuts : undefined,
    listFields: fields,
  });
}

/** 古いバンドルには無い。読めない項目だけを除き、店と記録の復元は止めない。 */
export function readBundleSetup(value: unknown): BundleSetup | undefined {
  if (!isRecord(value)) return undefined;
  const labels = isRecord(value.labels) ? value.labels : {};
  return {
    labels: {
      genre: readLabels(labels.genre),
      area: readLabels(labels.area),
      tag: readLabels(labels.tag),
    },
    lists: readLabels(value.lists),
    smartLists: records(value.smartLists).flatMap(({ name, icon, color, rule }) =>
      typeof name === "string" && name.trim() && typeof rule === "string"
        ? [compact({ name: name.trim(), icon: text(icon), color: text(color), rule })]
        : [],
    ),
    favorites: records(value.favorites).flatMap(({ scope, name, criteria }) => {
      const read = readCriteria(criteria);
      return read && text(name) && (scope === "search" || scope === "decision")
        ? [{ scope, name: name as string, criteria: read } as const]
        : [];
    }),
    preferences: readPreferences(value.preferences),
  };
}

const MODES = ["gacha", "swipe", "roulette", "vote", "ranking"];
const STATUSES = ["completed", "replaced", "undone"];

export function readBundleDecisions(value: unknown): BundleDecision[] {
  return records(value).flatMap((item) => {
    const { ref, restaurantRef, mode, status, createdAt, completedAt } = item;
    if (!text(ref) || !text(restaurantRef) || !isDate(createdAt) || !isDate(completedAt)) return [];
    if (!MODES.includes(mode as string) || !STATUSES.includes(status as string)) return [];
    const decision = {
      ref,
      restaurantRef,
      mode,
      status,
      createdAt,
      completedAt,
      origin: item.origin === "today" || item.origin === "detail" ? item.origin : undefined,
      drawMethod: text(item.drawMethod) && resolveDraw({ method: item.drawMethod as string }).method,
      drawCount: count(item.drawCount),
      participantCount: count(item.participantCount),
      undoneAt: isDate(item.undoneAt) ? item.undoneAt : undefined,
      recordPromptDismissedAt: isDate(item.recordPromptDismissedAt)
        ? item.recordPromptDismissedAt
        : undefined,
      replacesRef: text(item.replacesRef),
      filters: readCriteria(item.filters),
    };
    return [compact(decision) as BundleDecision];
  });
}
