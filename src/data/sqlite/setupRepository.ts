import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";

import {
  listCriteriaLabels,
  mapCriteriaLabels,
  type AnyCriteria,
  type LabelKind,
} from "@/domain/criteriaParts";
import type { FormPreset } from "@/domain/formPresets";
import type { AppPreferences, DraftLabel } from "@/domain/models";
import { normalizeCriteria } from "@/domain/searchCriteria";
import { parseSmartRule, serializeSmartRule } from "@/domain/smartList";
import type {
  BundleDecision,
  BundleLabel,
  BundleSetup,
  PortablePreferences,
} from "@/services/backup/setup";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { SqliteSavedSearchRepository } from "./savedSearchRepository";
import { areas, decisionSessions, genres, lists, restaurants, tags } from "./schema";
import { SqliteSettingsRepository } from "./settingsRepository";
import { newId, nowIso } from "./util";

const PORTABLE_KEYS = [
  "searchSort",
  "viewMode",
  "lastGacha",
  "handoff",
  "quickPinId",
  "formLayout",
  "formDefaults",
  "formTemplates",
  "homeLayout",
  "shortcuts",
  "listFields",
] as const satisfies (keyof PortablePreferences)[];

/** 復元で名前からラベルを引く・作る処理。importRepository が持つ対応表を使う。 */
export interface LabelResolver {
  label: (kind: LabelKind, label: BundleLabel) => Promise<string>;
  list: (label: BundleLabel) => Promise<string>;
  /** バンドルの pinTypes の id と、復元先の id。 */
  pins: ReadonlyMap<string, string>;
}

/**
 * フルバックアップの、店と記録以外の書き出しと復元 (docs/architecture/data-backup.md)。
 * 復元は importRepository のトランザクションの中で呼ぶ。端末にあるものは変えず、無いものだけを足す。
 */
export class SqliteSetupRepository {
  private readonly settings: SqliteSettingsRepository;
  private readonly savedSearches: SqliteSavedSearchRepository;

  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {
    this.settings = new SqliteSettingsRepository(db, ownerId);
    this.savedSearches = new SqliteSavedSearchRepository(db, ownerId);
  }

  async exportSetup(): Promise<BundleSetup> {
    const ownerId = await this.ownerId();
    const [genreRows, areaRows, tagRows, listRows, search, decision, preferences] =
      await Promise.all([
        this.db.select().from(genres).where(eq(genres.ownerId, ownerId)),
        this.db.select().from(areas).where(eq(areas.ownerId, ownerId)),
        this.db.select().from(tags).where(eq(tags.ownerId, ownerId)),
        this.db
          .select()
          .from(lists)
          .where(eq(lists.ownerId, ownerId))
          .orderBy(asc(lists.sortOrder), asc(lists.createdAt)),
        this.savedSearches.listFavorites(),
        this.savedSearches.listDecisionFavorites(),
        this.settings.getPreferences(),
      ]);
    const look = (row: { icon: string | null; color: string | null }) => ({
      ...(row.icon && { icon: row.icon }),
      ...(row.color && { color: row.color }),
    });
    const label = (row: { id: string; name: string; icon: string | null; color: string | null }) => ({
      id: row.id,
      name: row.name,
      ...look(row),
    });
    const favorite =
      (scope: "search" | "decision") =>
      (item: { name?: string; criteria: AnyCriteria }) => ({
        scope,
        name: item.name ?? "お気に入り条件",
        criteria: item.criteria,
      });
    return {
      labels: {
        genre: genreRows.map(label),
        area: areaRows.map(label),
        tag: tagRows.map((row) => ({ ...label(row), category: row.category })),
      },
      lists: listRows.filter((row) => row.rule === null).map(label),
      smartLists: listRows.flatMap((row) =>
        row.rule === null ? [] : [{ name: row.name, ...look(row), rule: row.rule }],
      ),
      // 新しい順で読んでいるので、復元したときに同じ並びになるよう古い順にする。
      favorites: [
        ...search.map(favorite("search")).reverse(),
        ...decision.map(favorite("decision")).reverse(),
      ],
      preferences: Object.fromEntries(
        PORTABLE_KEYS.flatMap((key) =>
          preferences[key] === undefined ? [] : [[key, preferences[key]]],
        ),
      ),
    };
  }

  /** バックアップに入る店を決めた記録。 */
  async exportDecisions(): Promise<BundleDecision[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select({ session: decisionSessions })
      .from(decisionSessions)
      .innerJoin(restaurants, eq(decisionSessions.decidedRestaurantId, restaurants.id))
      .where(
        and(
          eq(decisionSessions.ownerId, ownerId),
          inArray(decisionSessions.status, ["completed", "replaced", "undone"]),
          isNotNull(decisionSessions.completedAt),
          liveRestaurant(ownerId),
        ),
      )
      .orderBy(asc(decisionSessions.completedAt));
    return rows.map(({ session }) => {
      const decision = {
        ref: session.id,
        restaurantRef: session.decidedRestaurantId,
        mode: session.mode,
        status: session.status,
        createdAt: session.createdAt,
        completedAt: session.completedAt,
        origin: session.origin,
        drawMethod: session.drawMethod,
        drawCount: session.drawCount,
        participantCount: session.participantCount,
        undoneAt: session.undoneAt,
        recordPromptDismissedAt: session.recordPromptDismissedAt,
        replacesRef: session.replacesSessionId,
        filters: session.filters && JSON.parse(session.filters),
      };
      return Object.fromEntries(
        Object.entries(decision).filter(([, value]) => value !== null),
      ) as unknown as BundleDecision;
    });
  }

  /** 条件を復元先の ID に直す関数を作る。名前も分からない参照は元の ID のまま残し、「要修正」にする。 */
  async buildCriteriaMapper(
    setup: BundleSetup | undefined,
    decisions: BundleDecision[],
    resolver: LabelResolver,
  ): Promise<<T extends AnyCriteria>(criteria: T) => T> {
    const ids = new Map<string, string>();
    const used = [
      ...(setup?.smartLists ?? []).map(({ rule }) => parseSmartRule(rule).criteria),
      ...(setup?.favorites ?? []).map(({ criteria }) => criteria),
      ...(setup?.preferences.shortcuts ?? []).map(({ criteria }) => criteria),
      ...(setup?.preferences.lastGacha ? [setup.preferences.lastGacha.filter] : []),
      ...decisions.flatMap(({ filters }) => (filters ? [filters] : [])),
    ];
    for (const { kind, id } of used.flatMap(listCriteriaLabels)) {
      const key = `${kind}:${id}`;
      if (ids.has(key)) continue;
      if (kind === "pin") {
        const pin = resolver.pins.get(id);
        if (pin) ids.set(key, pin);
        continue;
      }
      const label = setup?.labels[kind].find((item) => item.id === id);
      if (label) ids.set(key, await resolver.label(kind, label));
    }
    return (criteria) => mapCriteriaLabels(criteria, (kind, id) => ids.get(`${kind}:${id}`));
  }

  /** 戻り値は、足した件数。 */
  async restoreSetup(
    setup: BundleSetup,
    mapCriteria: <T extends AnyCriteria>(criteria: T) => T,
    resolver: LabelResolver,
  ): Promise<number> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    let added = 0;

    const existing = await this.db
      .select({ name: lists.name, sortOrder: lists.sortOrder })
      .from(lists)
      .where(eq(lists.ownerId, ownerId));
    const names = new Set(existing.map(({ name }) => name));
    let sortOrder = Math.max(-1, ...existing.map((list) => list.sortOrder));
    for (const { name, icon, color, rule } of setup.smartLists) {
      if (names.has(name)) continue;
      const smart = parseSmartRule(rule);
      sortOrder += 1;
      await this.db.insert(lists).values({
        id: newId(),
        ownerId,
        name,
        icon,
        color,
        sortOrder,
        // 読めない条件は書き換えず、直すまで0件で止めておく。
        rule: smart.unreadable ? rule : serializeSmartRule(mapCriteria(smart.criteria)),
        createdAt: now,
        updatedAt: now,
      });
      names.add(name);
      added += 1;
    }

    const [search, decision] = await Promise.all([
      this.savedSearches.listFavorites(),
      this.savedSearches.listDecisionFavorites(),
    ]);
    const known = { search: new Set(search.map((f) => f.name)), decision: new Set(decision.map((f) => f.name)) };
    for (const { scope, name, criteria } of setup.favorites) {
      if (known[scope].has(name)) continue;
      const mapped = mapCriteria(criteria);
      if (scope === "search") await this.savedSearches.addFavorite(name, mapped);
      else await this.savedSearches.addDecisionFavorite(name, mapped);
      added += 1;
    }

    const labelsOf = async (
      kind: "genre" | "area" | "tag" | "list",
      items: DraftLabel[] | undefined,
    ): Promise<DraftLabel[] | undefined> => {
      if (!items) return undefined;
      const source = kind === "list" ? setup.lists : setup.labels[kind];
      const next: DraftLabel[] = [];
      for (const item of items) {
        const label = source.find(({ id }) => id === item.id);
        const id =
          label && (kind === "list" ? await resolver.list(label) : await resolver.label(kind, label));
        next.push(id ? { id, name: item.name } : item);
      }
      return next;
    };
    const mapPreset = async (preset: FormPreset): Promise<FormPreset> => {
      const mapped = {
        ...preset,
        genres: await labelsOf("genre", preset.genres),
        areas: await labelsOf("area", preset.areas),
        tags: await labelsOf("tag", preset.tags),
        lists: await labelsOf("list", preset.lists),
      };
      return Object.fromEntries(Object.entries(mapped).filter(([, value]) => value !== undefined));
    };

    const { shortcuts, formTemplates, formDefaults, lastGacha, quickPinId, ...plain } =
      setup.preferences;
    const current = await this.settings.getPreferences();
    const fill = async <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => {
      if (value === undefined || current[key] !== undefined) return;
      await this.settings.setPreference(key, value);
      added += 1;
    };
    /** 同じものを続けて復元しても増やさない。 */
    const append = async <K extends "shortcuts" | "formTemplates">(
      key: K,
      items: NonNullable<AppPreferences[K]>,
    ) => {
      const mine = (current[key] ?? []) as { id: string; name: string }[];
      const fresh = (items as { id: string; name: string }[]).filter(
        (item) => !mine.some(({ id, name }) => id === item.id || name === item.name),
      );
      if (fresh.length === 0) return;
      await this.settings.setPreference(key, [...mine, ...fresh] as AppPreferences[K]);
      added += fresh.length;
    };
    for (const [key, value] of Object.entries(plain)) {
      await fill(key as keyof AppPreferences, value as never);
    }
    await fill(
      "lastGacha",
      lastGacha && { ...lastGacha, filter: mapCriteria(lastGacha.filter) },
    );
    await fill("quickPinId", quickPinId && (resolver.pins.get(quickPinId) ?? quickPinId));
    await fill("formDefaults", formDefaults && (await mapPreset(formDefaults)));
    await append(
      "shortcuts",
      (shortcuts ?? []).map((item) => ({
        ...item,
        criteria: normalizeCriteria(mapCriteria(item.criteria)),
      })),
    );
    const templates = [];
    for (const item of formTemplates ?? []) {
      templates.push({ ...item, preset: await mapPreset(item.preset) });
    }
    await append("formTemplates", templates);
    return added;
  }

  /** 新しく作った店の決定だけを戻す。戻り値は、元の ID から復元後の ID への対応。 */
  async restoreDecisions(
    decisions: BundleDecision[],
    restaurantIds: ReadonlyMap<string, string>,
    mapCriteria: <T extends AnyCriteria>(criteria: T) => T,
  ): Promise<Map<string, string>> {
    const ownerId = await this.ownerId();
    const targets = decisions.filter(({ restaurantRef }) => restaurantIds.has(restaurantRef));
    const taken = new Set<string>();
    for (let i = 0; i < targets.length; i += 100) {
      const rows = await this.db
        .select({ id: decisionSessions.id })
        .from(decisionSessions)
        .where(inArray(decisionSessions.id, targets.slice(i, i + 100).map(({ ref }) => ref)));
      rows.forEach(({ id }) => taken.add(id));
    }
    const ids = new Map<string, string>();
    for (const { ref } of targets) {
      if (!ids.has(ref)) ids.set(ref, taken.has(ref) ? newId() : ref);
    }
    const seen = new Set<string>();
    for (const { ref, restaurantRef, replacesRef, filters, ...rest } of targets) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      await this.db.insert(decisionSessions).values({
        ...rest,
        id: ids.get(ref)!,
        ownerId,
        decidedRestaurantId: restaurantIds.get(restaurantRef)!,
        replacesSessionId: replacesRef && ids.get(replacesRef),
        filters: filters && JSON.stringify(mapCriteria(filters)),
      });
    }
    return ids;
  }
}
