import {
  and,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import type {
  CandidateFilter,
  LabelCriteria,
  RatingRangeCriteria,
  RestaurantSearchCriteria,
} from "@/domain/models";
import { NORMAL_PIN_ID } from "@/domain/pins";
import { normalizeSearchText } from "@/domain/searchText";
import type { SmartList } from "@/domain/smartList";

import type { db as Database } from "./client";
import {
  areas,
  genres,
  pinTypes,
  restaurantAreas,
  restaurantGenres,
  restaurantPins,
  restaurants,
  restaurantTags,
  tags,
} from "./schema";

/** 探すと決定モードで同じ意味を持つ条件。両方の型がそのまま渡せる。 */
export interface SharedCriteria extends RatingRangeCriteria, LabelCriteria {
  areaIds?: string[];
  genreIds?: string[];
  tagIds?: string[];
  budgetMax?: number;
  excludeUnknownBudget?: boolean;
  favoriteOnly?: boolean;
}

type LinkTable = SQLiteTable & { restaurantId: SQLiteColumn };

/**
 * 店の属性で絞る条件 (docs/specs/follow-up/registration-and-search.md #値と条件の優先順)。
 * 探す・候補抽出・件数・スマートリストがここを通ることで、同じ条件なら同じ店になる。
 * 条件どうしは AND。関連表は店ごとの副問い合わせで引き、行が重複しないようにする。
 */
export function buildSharedConditions(
  db: typeof Database,
  ownerId: string,
  criteria: SharedCriteria,
  now: string,
): SQL[] {
  const conditions: SQL[] = [];
  const linked = (table: LinkTable, column: SQLiteColumn, ids: string[]) =>
    inArray(
      restaurants.id,
      db.select({ id: table.restaurantId }).from(table).where(inArray(column, ids)),
    );

  if (criteria.areaIds?.length) {
    conditions.push(linked(restaurantAreas, restaurantAreas.areaId, criteria.areaIds));
  }
  if (criteria.genreIds?.length) {
    conditions.push(linked(restaurantGenres, restaurantGenres.genreId, criteria.genreIds));
  }
  if (criteria.tagIds?.length) {
    if (criteria.tagMatch === "all") {
      for (const tagId of new Set(criteria.tagIds)) {
        conditions.push(linked(restaurantTags, restaurantTags.tagId, [tagId]));
      }
    } else {
      conditions.push(linked(restaurantTags, restaurantTags.tagId, criteria.tagIds));
    }
  }
  if (criteria.excludeGenreIds?.length) {
    const ids = [...new Set(criteria.excludeGenreIds)];
    conditions.push(
      notExists(
        db
          .select({ one: sql`1` })
          .from(restaurantGenres)
          .where(
            and(
              eq(restaurantGenres.restaurantId, restaurants.id),
              inArray(restaurantGenres.genreId, ids),
            ),
          ),
      ),
      // 除外するラベルが消えていたら、対象を広げずに0件で止める。
      sql`(SELECT count(*) FROM ${genres} WHERE ${and(eq(genres.ownerId, ownerId), inArray(genres.id, ids))}) = ${ids.length}`,
    );
  }
  if (criteria.excludeTagIds?.length) {
    const ids = [...new Set(criteria.excludeTagIds)];
    conditions.push(
      notExists(
        db
          .select({ one: sql`1` })
          .from(restaurantTags)
          .where(
            and(
              eq(restaurantTags.restaurantId, restaurants.id),
              inArray(restaurantTags.tagId, ids),
            ),
          ),
      ),
      sql`(SELECT count(*) FROM ${tags} WHERE ${and(eq(tags.ownerId, ownerId), inArray(tags.id, ids))}) = ${ids.length}`,
    );
  }
  if (criteria.pinIds?.length) conditions.push(buildPinCondition(db, criteria.pinIds, now));
  if (criteria.budgetMax !== undefined) {
    conditions.push(buildBudgetCondition(criteria.budgetMax, criteria.excludeUnknownBudget));
  }
  if (criteria.favoriteOnly) conditions.push(eq(restaurants.favorite, 1));
  conditions.push(...buildRatingRangeConditions(criteria));
  return conditions;
}

/** 決定モードの条件。候補の抽出・件数・スマートリストで同じものを使う。 */
export function buildCandidateFilterConditions(
  db: typeof Database,
  ownerId: string,
  filter: CandidateFilter,
  now: Date,
): SQL[] {
  const conditions: SQL[] = [];
  // 訪問済みは既定で含む。visitedOnlyは訪問済みだけ、excludeVisitedは未訪問だけに絞る。
  // 殿堂入り指定時は既存挙動を保ち、訪問済み除外を適用しない(殿堂入りは訪問済みが前提)。
  if (filter.visitedOnly) {
    conditions.push(eq(restaurants.visited, 1));
  } else if (filter.excludeVisited && !filter.hallOfFame) {
    conditions.push(eq(restaurants.visited, 0));
  }
  if (filter.hallOfFame) conditions.push(eq(restaurants.hallOfFame, 1));
  if (filter.recentVisitDays !== undefined) {
    // 訪問日が分からない店は除外しない。
    conditions.push(
      or(
        isNull(restaurants.lastVisitedAt),
        lt(restaurants.lastVisitedAt, recentVisitCutoff(filter.recentVisitDays, now)),
      )!,
    );
  }
  conditions.push(...buildSharedConditions(db, ownerId, filter, now.toISOString()));
  return conditions;
}

/**
 * スマートリストに入る店の条件 (docs/specs/follow-up/pins-and-personalization.md PLUS01)。
 * 日付は開いた時点の端末の暦で数える。参照先のラベルが1つでも消えていたら、
 * 意味の変わった条件で続けず0件で止める。
 */
export async function buildSmartListConditions(
  db: typeof Database,
  ownerId: string,
  { criteria, unreadable }: SmartList,
  now: Date,
): Promise<SQL[]> {
  if (unreadable) return [sql`0`];
  const conditions = buildCandidateFilterConditions(db, ownerId, criteria, now);
  const keyword = await buildKeywordCondition(db, ownerId, criteria);
  if (keyword) conditions.push(keyword);
  if (criteria.savedDaysMin) {
    conditions.push(lt(restaurants.createdAt, recentVisitCutoff(criteria.savedDaysMin, now)));
  }
  if (criteria.lastVisitDaysMin) {
    conditions.push(
      isNotNull(restaurants.lastVisitedAt),
      lt(restaurants.lastVisitedAt, recentVisitCutoff(criteria.lastVisitDaysMin, now)),
    );
  }
  if (criteria.savedThisMonth) {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    conditions.push(gte(restaurants.createdAt, monthStart));
  }
  const references = [
    [genres, criteria.genreIds],
    [areas, criteria.areaIds],
    [tags, criteria.tagIds],
    [pinTypes, criteria.pinIds?.filter((id) => id !== NORMAL_PIN_ID)],
  ] as const;
  for (const [table, ids] of references) {
    if (!ids?.length) continue;
    conditions.push(
      sql`(SELECT count(*) FROM ${table} WHERE ${and(eq(table.ownerId, ownerId), inArray(table.id, ids))}) = ${ids.length}`,
    );
  }
  return conditions;
}

/** 店名・愛称、または保存した項目全体への部分一致。文字がなければ undefined。 */
export async function buildKeywordCondition(
  db: typeof Database,
  ownerId: string,
  criteria: Pick<RestaurantSearchCriteria, "nameQuery" | "searchScope">,
): Promise<SQL | undefined> {
  const key = normalizeSearchText(criteria.nameQuery);
  if (!key) return undefined;
  // lower(name)を毎回計算せず、保存時に作る検索用カラムへ部分一致する。
  const nameMatch = sql`(instr(${restaurants.searchName}, ${key}) > 0 OR instr(${restaurants.searchNickname}, ${key}) > 0)`;
  if (criteria.searchScope !== "all") return nameMatch;
  // ラベル名の表記揺れは SQL で吸収できないので、名前の一致は JS 側で見る。
  const matching = async (table: typeof genres | typeof areas | typeof tags) => {
    const rows = await db
      .select({ id: table.id, name: table.name })
      .from(table)
      .where(eq(table.ownerId, ownerId));
    return rows.filter((row) => normalizeSearchText(row.name).includes(key)).map(({ id }) => id);
  };
  const [genreIds, areaIds, tagIds] = await Promise.all([
    matching(genres),
    matching(areas),
    matching(tags),
  ]);
  const labeled = (
    table: typeof restaurantGenres | typeof restaurantAreas | typeof restaurantTags,
    column: SQLiteColumn,
    ids: string[],
  ) =>
    ids.length > 0
      ? exists(
          db
            .select({ id: table.restaurantId })
            .from(table)
            .where(and(eq(table.restaurantId, restaurants.id), inArray(column, ids))),
        )
      : undefined;
  return or(
    nameMatch,
    sql`instr(${restaurants.searchText}, ${key}) > 0`,
    labeled(restaurantGenres, restaurantGenres.genreId, genreIds),
    labeled(restaurantAreas, restaurantAreas.areaId, areaIds),
    labeled(restaurantTags, restaurantTags.tagId, tagIds),
  );
}

/** 今日を含む直近days暦日の始まり(端末のローカル0時)をUTC ISOで返す。 */
export function recentVisitCutoff(days: number, now: Date): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).toISOString();
}

/** 通常ピンが有効か。期限と同時刻からは付いていない扱い。 */
export function normalPinActive(now: string): SQL {
  return and(
    isNotNull(restaurants.pinnedAt),
    or(isNull(restaurants.pinExpiresAt), sql`${restaurants.pinExpiresAt} > ${now}`),
  )!;
}

export function colorPinActive(now: string): SQL {
  return or(isNull(restaurantPins.expiresAt), sql`${restaurantPins.expiresAt} > ${now}`)!;
}

/** 選んだピンのいずれかが付いている店。 */
export function buildPinCondition(db: typeof Database, pinIds: string[], now: string): SQL {
  const typeIds = pinIds.filter((id) => id !== NORMAL_PIN_ID);
  return or(
    pinIds.includes(NORMAL_PIN_ID) ? normalPinActive(now) : undefined,
    typeIds.length > 0
      ? inArray(
          restaurants.id,
          db
            .select({ id: restaurantPins.restaurantId })
            .from(restaurantPins)
            .where(and(inArray(restaurantPins.pinTypeId, typeIds), colorPinActive(now))),
        )
      : undefined,
  )!;
}

/**
 * 予算上限の条件。price_rangeは自由文字列(例"3000円")のため先頭の数値をベストエフォートで
 * 抽出する(SQLiteのCASTは先頭の数値以外を無視し、数値が無ければ0になる)。
 * 既定では未入力・数値化できない店も残し、excludeUnknown指定時だけ外す。
 */
function buildBudgetCondition(budgetMax: number, excludeUnknown: boolean | undefined): SQL {
  const amount = sql`CAST(${restaurants.priceRange} AS INTEGER)`;
  if (excludeUnknown) {
    return and(
      isNotNull(restaurants.priceRange),
      sql`${amount} > 0`,
      sql`${amount} <= ${budgetMax}`,
    )!;
  }
  return or(isNull(restaurants.priceRange), sql`${amount} <= ${budgetMax}`)!;
}

/**
 * 評価レンジ(0..5、両端含む)の条件。決定モードの候補抽出と探すタブの検索で共有する。
 * 0は未評価(personal_rating=0)も含むため、下限0は呼び出し側で未指定として渡ってくる。
 */
function buildRatingRangeConditions(criteria: RatingRangeCriteria): SQL[] {
  const conditions: SQL[] = [];
  if (criteria.desireLevelMin !== undefined) {
    conditions.push(gte(restaurants.desireLevel, criteria.desireLevelMin));
  }
  if (criteria.desireLevelMax !== undefined) {
    conditions.push(lte(restaurants.desireLevel, criteria.desireLevelMax));
  }
  if (criteria.personalRatingMin !== undefined) {
    conditions.push(gte(restaurants.personalRating, criteria.personalRatingMin));
  }
  if (criteria.personalRatingMax !== undefined) {
    conditions.push(lte(restaurants.personalRating, criteria.personalRatingMax));
  }
  return conditions;
}
