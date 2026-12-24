import { and, asc, eq, isNotNull, sql } from "drizzle-orm";

import type { ConditionRepository, ConditionUsage } from "@/data/repository";
import { candidateFilterKey, normalizeCandidateFilter } from "@/domain/candidateFilterCriteria";
import {
  criteriaUses,
  replaceCriteriaLabel,
  type AnyCriteria,
  type LabelKind,
} from "@/domain/criteriaParts";
import {
  LabelMergeConflictError,
  type LabelMergePreview,
  type LabelMergeResolutions,
  type MergeableLabelKind,
} from "@/domain/labelMerge";
import type { FormPreset } from "@/domain/formPresets";
import type { AppPreferences, DraftForm, DraftLabel } from "@/domain/models";
import { criteriaKey, normalizeCriteria } from "@/domain/searchCriteria";
import { parseSmartRule, serializeSmartRule } from "@/domain/smartList";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { DECISION_CRITERIA_KEY_PREFIX } from "./savedSearchRepository";
import { areas, decisionSessions, drafts, genres, lists, restaurants, savedSearches, tags } from "./schema";
import { SqliteSettingsRepository } from "./settingsRepository";

/** 条件を保存している場所の1つ。save は条件だけを書き換える。 */
interface StoredCondition extends ConditionUsage {
  key: string;
  criteria: AnyCriteria;
  save: (criteria: AnyCriteria) => Promise<void>;
  /** 成り立たなくなったら消してよいもの(検索履歴)だけが持つ。 */
  discard?: () => Promise<void>;
}

const LABEL_TABLES = {
  genre: { master: genres, link: "restaurant_genres", column: "genre_id", form: "genres" },
  area: { master: areas, link: "restaurant_areas", column: "area_id", form: "areas" },
  tag: { master: tags, link: "restaurant_tags", column: "tag_id", form: "tags" },
} as const;

/**
 * 保存した条件が参照しているラベル (docs/specs/follow-up/registration-and-search.md #データ要件)。
 * ラベルを消す・まとめる前に影響を示し、まとめるときは参照を付け替える。
 * 条件を保存する場所を足したら、ここの listAll にも加えること。
 */
export class SqliteConditionRepository implements ConditionRepository {
  private readonly settings: SqliteSettingsRepository;

  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {
    this.settings = new SqliteSettingsRepository(db, ownerId);
  }

  async listUsages(kind: LabelKind, id: string): Promise<ConditionUsage[]> {
    return (await this.listAll())
      .filter((item) => !item.discard && criteriaUses(item.criteria, kind, id))
      .map(({ place, name }) => ({ place, name }));
  }

  async previewLabelMerge(
    kind: MergeableLabelKind,
    fromId: string,
    toId: string,
  ): Promise<LabelMergePreview> {
    const { link, column } = LABEL_TABLES[kind];
    const linkTable = sql.identifier(link);
    const linkColumn = sql.identifier(column);
    const [row] = await this.db
      .select({
        total: sql<number>`count(*)`,
        both: sql<number>`coalesce(sum(EXISTS (SELECT 1 FROM ${linkTable} o WHERE o.restaurant_id = ${restaurants.id} AND o.${linkColumn} = ${toId})), 0)`,
      })
      .from(restaurants)
      .where(
        and(
          liveRestaurant(await this.ownerId()),
          sql`EXISTS (SELECT 1 FROM ${linkTable} l WHERE l.restaurant_id = ${restaurants.id} AND l.${linkColumn} = ${fromId})`,
        ),
      );
    const used = (await this.listAll()).filter(({ criteria }) =>
      criteriaUses(criteria, kind, fromId),
    );
    const conflicts = (item: StoredCondition) =>
      replaceCriteriaLabel(item.criteria, kind, fromId, toId).conflict;
    const preferences = await this.settings.getPreferences();
    const formKey = LABEL_TABLES[kind].form;
    const inPreset = (preset?: FormPreset) => !!preset?.[formKey]?.some(({ id }) => id === fromId);
    return {
      restaurantCount: Number(row.total),
      alreadyBoth: Number(row.both),
      usages: used.filter((item) => !item.discard).map(({ place, name }) => ({ place, name })),
      conflicts: used
        .filter((item) => !item.discard && conflicts(item))
        .map(({ key, name }) => ({ key, name })),
      droppedHistory: used.filter((item) => item.discard && conflicts(item)).length,
      draftCount: (await this.listDraftForms()).filter(({ form }) => inPreset(form)).length,
      templateNames: [
        ...(inPreset(preferences.formDefaults) ? ["登録画面の初期値"] : []),
        ...(preferences.formTemplates ?? [])
          .filter(({ preset }) => inPreset(preset))
          .map(({ name }) => `テンプレート「${name}」`),
      ],
    };
  }

  async mergeLabels(
    kind: MergeableLabelKind,
    fromId: string,
    toId: string,
    resolutions: LabelMergeResolutions = {},
  ): Promise<void> {
    const ownerId = await this.ownerId();
    const { master, link, column, form: formKey } = LABEL_TABLES[kind];
    const owned = await this.db
      .select({ id: master.id, name: master.name })
      .from(master)
      .where(and(eq(master.ownerId, ownerId), sql`${master.id} IN (${fromId}, ${toId})`));
    const target = owned.find(({ id }) => id === toId);
    if (fromId === toId || owned.length !== 2 || !target) throw new Error("label not found");

    for (const item of await this.listAll()) {
      if (!criteriaUses(item.criteria, kind, fromId)) continue;
      const next = replaceCriteriaLabel(item.criteria, kind, fromId, toId, resolutions[item.key]);
      if (!next.conflict) await item.save(next.criteria);
      else if (item.discard) await item.discard();
      else throw new LabelMergeConflictError(item.name);
    }

    // 決めたときの条件も、同じラベルとして見返せるようにする。使用中の条件ではないので影響には数えない。
    const sessions = await this.db
      .select({ id: decisionSessions.id, filters: decisionSessions.filters })
      .from(decisionSessions)
      .where(
        and(
          eq(decisionSessions.ownerId, ownerId),
          sql`instr(${decisionSessions.filters}, ${fromId}) > 0`,
        ),
      );
    for (const session of sessions) {
      const filters = JSON.parse(session.filters!) as AnyCriteria;
      const next = replaceCriteriaLabel(filters, kind, fromId, toId);
      if (next.conflict) continue;
      await this.db
        .update(decisionSessions)
        .set({ filters: JSON.stringify(next.criteria) })
        .where(eq(decisionSessions.id, session.id));
    }

    const swap = (labels: DraftLabel[] | undefined) => swapLabel(labels, fromId, target);
    const swapPreset = <T extends FormPreset | DraftForm>(preset: T): T =>
      preset[formKey] ? { ...preset, [formKey]: swap(preset[formKey]) } : preset;
    for (const { id, form } of await this.listDraftForms()) {
      if (!form[formKey]?.some((label) => label.id === fromId)) continue;
      // 入力した内容は変わらないので、更新日時は動かさない。
      await this.db
        .update(drafts)
        .set({ formData: JSON.stringify(swapPreset(form)) })
        .where(eq(drafts.id, id));
    }
    const preferences = await this.settings.getPreferences();
    const save = <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) =>
      this.settings.setPreference(key, value);
    if (preferences.formDefaults) await save("formDefaults", swapPreset(preferences.formDefaults));
    if (preferences.formTemplates) {
      await save(
        "formTemplates",
        preferences.formTemplates.map((item) => ({ ...item, preset: swapPreset(item.preset) })),
      );
    }
    if (kind === "tag" && preferences.recentTagIds) {
      await save("recentTagIds", [
        ...new Set(preferences.recentTagIds.map((id) => (id === fromId ? toId : id))),
      ]);
    }

    // ゴミ箱の中の店も付け替え、戻したときにラベルが消えないようにする。
    await this.db.run(sql`
      INSERT OR IGNORE INTO ${sql.identifier(link)} (restaurant_id, ${sql.identifier(column)})
      SELECT restaurant_id, ${toId} FROM ${sql.identifier(link)}
      WHERE ${sql.identifier(column)} = ${fromId}`);
    await this.db.delete(master).where(and(eq(master.id, fromId), eq(master.ownerId, ownerId)));
  }

  /** 写真のパスなどを変えないよう、保存されている形のまま読む。 */
  private async listDraftForms(): Promise<{ id: string; form: DraftForm }[]> {
    const rows = await this.db
      .select({ id: drafts.id, formData: drafts.formData })
      .from(drafts)
      .where(eq(drafts.ownerId, await this.ownerId()));
    return rows.flatMap(({ id, formData }) =>
      formData ? [{ id, form: JSON.parse(formData) as DraftForm }] : [],
    );
  }

  private async listAll(): Promise<StoredCondition[]> {
    const saved = await this.db
      .select()
      .from(savedSearches)
      .where(eq(savedSearches.ownerId, await this.ownerId()))
      .orderBy(asc(savedSearches.createdAt));
    const { lastGacha, shortcuts = [] } = await this.settings.getPreferences();
    const smartLists = await this.db
      .select({ id: lists.id, name: lists.name, rule: lists.rule })
      .from(lists)
      .where(and(eq(lists.ownerId, await this.ownerId()), isNotNull(lists.rule)));
    return [
      ...saved.map((row): StoredCondition => {
        const history = row.kind === "history";
        const discard = async () => {
          await this.db.delete(savedSearches).where(eq(savedSearches.id, row.id));
        };
        return {
          key: row.id,
          place: "favorite",
          name: row.name ?? "名前のない条件",
          criteria: JSON.parse(row.criteria) as AnyCriteria,
          save: async (criteria) => {
            const next = serialize(criteria, row.criteriaKey);
            const twin =
              history &&
              (
                await this.db
                  .select({ id: savedSearches.id })
                  .from(savedSearches)
                  .where(
                    and(
                      eq(savedSearches.ownerId, row.ownerId),
                      eq(savedSearches.kind, "history"),
                      eq(savedSearches.criteriaKey, next.criteriaKey),
                    ),
                  )
              ).some(({ id }) => id !== row.id);
            // 付け替えて同じ条件になった履歴は、1件にまとめる。
            if (twin) await discard();
            else await this.db.update(savedSearches).set(next).where(eq(savedSearches.id, row.id));
          },
          ...(history && { discard }),
        };
      }),
      ...(lastGacha
        ? [
            {
              key: "lastGacha",
              place: "lastGacha" as const,
              name: "前回のガチャの条件",
              criteria: lastGacha.filter,
              save: (criteria: AnyCriteria) =>
                this.settings.setPreference("lastGacha", {
                  ...lastGacha,
                  filter: normalizeCandidateFilter(criteria),
                }),
            },
          ]
        : []),
      ...smartLists.flatMap(({ id, name, rule }): StoredCondition[] => {
        const smart = parseSmartRule(rule!);
        // 読めない条件は書き換えない。
        if (smart.unreadable) return [];
        return [
          {
            key: `list:${id}`,
            place: "smartList",
            name,
            criteria: smart.criteria,
            save: async (criteria) => {
              await this.db
                .update(lists)
                .set({ rule: serializeSmartRule(criteria) })
                .where(eq(lists.id, id));
            },
          },
        ];
      }),
      ...shortcuts.map(
        (shortcut): StoredCondition => ({
          key: `shortcut:${shortcut.id}`,
          place: "shortcut",
          name: shortcut.name,
          criteria: shortcut.criteria,
          save: async (criteria) => {
            // 同じ統合の中で前のショートカットが書き換わっているので、最新の並びへ重ねる。
            const latest = (await this.settings.getPreferences()).shortcuts ?? [];
            await this.settings.setPreference(
              "shortcuts",
              latest.map((item) =>
                item.id === shortcut.id ? { ...item, criteria: normalizeCriteria(criteria) } : item,
              ),
            );
          },
        }),
      ),
    ];
  }
}

/** 探すタブと決定モードで正準化が違うので、保存されていたキーの形に合わせる。 */
function serialize(criteria: AnyCriteria, currentKey: string) {
  if (currentKey.startsWith(DECISION_CRITERIA_KEY_PREFIX)) {
    const next = normalizeCandidateFilter(criteria);
    return {
      criteria: JSON.stringify(next),
      criteriaKey: `${DECISION_CRITERIA_KEY_PREFIX}${candidateFilterKey(next)}`,
    };
  }
  const next = normalizeCriteria(criteria);
  return { criteria: JSON.stringify(next), criteriaKey: criteriaKey(next) };
}

function swapLabel(
  labels: DraftLabel[] | undefined,
  fromId: string,
  to: DraftLabel,
): DraftLabel[] | undefined {
  const next = labels?.map((label) => (label.id === fromId ? { id: to.id, name: to.name } : label));
  return next?.filter((label, index) => next.findIndex(({ id }) => id === label.id) === index);
}
