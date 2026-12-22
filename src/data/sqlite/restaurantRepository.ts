import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type { RestaurantRepository } from "@/data/repository";
import type {
  CandidateFilter,
  CandidateQueryOptions,
  ListQuery,
  RatingRangeCriteria,
  Restaurant,
  RestaurantSearchCriteria,
  RestaurantSearchSort,
  SaveRestaurantInput,
} from "@/domain/models";
import { normalizeUrl } from "@/domain/urlNormalize";

import type { db as Database } from "./client";
import type { ActiveListProvider } from "./listRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import {
  decisionSessions,
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantTags,
  restaurants,
} from "./schema";
import { toRestaurant, toRestaurantsWithTags, toRestaurantWithTags } from "./mappers";
import { newId, nowIso } from "./util";
import { toStoredImagePath } from "./imagePath";

/**
 * Drizzle + expo-sqlite実装 (docs/database/schema.md `restaurants`)。
 *
 * 一覧(list)・候補抽出(pickCandidates/countCandidates)・検索(search)は、いま選んでいる
 * リストの店だけに絞る(docs/specs/lists.md)。決定エンジン・通知・画面はリストを意識しない。
 * 絞り込みを効かせる場所をここ 1 か所に集めて、文脈が一部の画面だけ効かない不整合を防ぐ。
 */
export class SqliteRestaurantRepository implements RestaurantRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    private readonly activeListId: ActiveListProvider = async () => null,
  ) {}

  /** いま選んでいるリストの店だけに絞る条件。「すべて」なら null。 */
  private async activeListCondition(): Promise<SQL | null> {
    const listId = await this.activeListId();
    if (!listId) return null;
    return sql`EXISTS (SELECT 1 FROM ${restaurantLists} WHERE ${restaurantLists.restaurantId} = ${restaurants.id} AND ${restaurantLists.listId} = ${listId})`;
  }

  async create(input: SaveRestaurantInput): Promise<Restaurant> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const id = newId();

    const [row] = await this.db
      .insert(restaurants)
      .values({
        id,
        ownerId,
        name: input.name?.trim() || "名称未設定",
        searchName: normalizeSearchText(input.name?.trim() || "名称未設定"),
        sourceUrl: input.sourceUrl,
        sourceType: input.sourceType,
        normalizedUrl: safeNormalizeUrl(input.sourceUrl),
        thumbnailUrl: toStoredImagePath(input.thumbnailUrl),
        desireLevel: input.desireLevel ?? 3,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return toRestaurant(row, []);
  }

  async findById(id: string): Promise<Restaurant | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), eq(restaurants.ownerId, ownerId)));
    if (!row) {
      return null;
    }
    return toRestaurantWithTags(this.db, row);
  }

  async findByIds(ids: string[]): Promise<Restaurant[]> {
    if (ids.length === 0) {
      return [];
    }
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), inArray(restaurants.id, ids)));
    // タグ/ジャンル/エリアは件数によらず3クエリで解決する。
    return toRestaurantsWithTags(this.db, rows);
  }

  async findByNormalizedUrl(normalizedUrl: string): Promise<Restaurant | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), eq(restaurants.normalizedUrl, normalizedUrl)));
    if (!row) {
      return null;
    }
    return toRestaurantWithTags(this.db, row);
  }

  async list(query: ListQuery): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const conditions = [eq(restaurants.ownerId, ownerId)];
    if (!query.includeArchived) {
      conditions.push(eq(restaurants.archived, 0));
    }
    if (!query.includeVisited) {
      conditions.push(eq(restaurants.visited, 0));
    }
    if (!query.ignoreActiveList) {
      const listCondition = await this.activeListCondition();
      if (listCondition) conditions.push(listCondition);
    }
    if (query.tagIds && query.tagIds.length > 0) {
      conditions.push(inArray(restaurants.id, await this.restaurantIdsWithAnyTag(query.tagIds)));
    }

    const orderColumn =
      query.sortBy === "desireLevel"
        ? restaurants.desireLevel
        : query.sortBy === "lastVisitedAt"
          ? restaurants.lastVisitedAt
          : restaurants.createdAt;

    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(...conditions))
      .orderBy(desc(orderColumn));

    return toRestaurantsWithTags(this.db, rows);
  }

  async update(id: string, patch: Partial<Restaurant>): Promise<Restaurant> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof restaurants.$inferInsert> = { updatedAt: nowIso() };

    if (patch.name !== undefined) {
      values.name = patch.name;
      values.searchName = normalizeSearchText(patch.name);
    }
    // URLは編集フォームで全欄空にでき、キーが渡されたらundefined=クリアとして扱う
    // (thumbnailUrl等と同じNULL上書き規約)。
    if ("sourceUrl" in patch) {
      values.sourceUrl = patch.sourceUrl ?? null;
      values.normalizedUrl = safeNormalizeUrl(patch.sourceUrl) ?? null;
    }
    if ("extraUrls" in patch) {
      values.extraUrls =
        patch.extraUrls && patch.extraUrls.length > 0 ? JSON.stringify(patch.extraUrls) : null;
    }
    // 任意メタ(画像/住所/予算)はキーが渡されたら値で上書きし、undefinedならNULLへ
    // 戻す。編集フォームで「削除/未選択に戻す」を成立させるため(lastSuggestedAtと同じ規約)。
    if ("thumbnailUrl" in patch) values.thumbnailUrl = toStoredImagePath(patch.thumbnailUrl) ?? null;
    if (patch.nearestStation !== undefined) values.nearestStation = patch.nearestStation;
    if ("address" in patch) values.address = patch.address ?? null;
    if ("priceRange" in patch) values.priceRange = patch.priceRange ?? null;
    if ("memo" in patch) values.memo = patch.memo ?? null;
    if (patch.desireLevel !== undefined) values.desireLevel = patch.desireLevel;
    if (patch.favorite !== undefined) values.favorite = patch.favorite ? 1 : 0;
    if (patch.personalRating !== undefined) values.personalRating = patch.personalRating;
    // 殿堂入りは決定モード共通フィルタの条件そのもの(＝決定品質の中核)なので
    // 登録数に無料上限を設けない (docs/specs/pro-features.md #無料のまま)。
    if (patch.hallOfFame !== undefined) values.hallOfFame = patch.hallOfFame ? 1 : 0;
    if (patch.visited !== undefined) values.visited = patch.visited ? 1 : 0;
    if (patch.visitCount !== undefined) values.visitCount = patch.visitCount;
    if (patch.archived !== undefined) values.archived = patch.archived ? 1 : 0;
    // last_suggested_atはキーが渡されたら値で上書きし、undefinedならNULLへ戻す。
    // ホームのスキップ取り消しで「未提案」状態を復元するために必要
    // (docs/specs/home-and-decision-ux.md #ホーム今日の一店)。
    if ("lastSuggestedAt" in patch) values.lastSuggestedAt = patch.lastSuggestedAt ?? null;
    if (patch.lastVisitedAt !== undefined) values.lastVisitedAt = patch.lastVisitedAt;

    await this.db
      .update(restaurants)
      .set(values)
      .where(and(eq(restaurants.id, id), eq(restaurants.ownerId, ownerId)));

    const updated = await this.findById(id);
    if (!updated) {
      throw new Error(`restaurant not found: ${id}`);
    }
    return updated;
  }

  async setArchived(id: string, archived: boolean): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .update(restaurants)
      .set({ archived: archived ? 1 : 0, updatedAt: nowIso() })
      .where(and(eq(restaurants.id, id), eq(restaurants.ownerId, ownerId)));
  }

  async delete(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    // decision_sessions.decided_restaurant_idはON DELETE指定なし(NO ACTION)のため、
    // 先に参照を外さないとFK制約で削除が失敗する。セッション自体は決定履歴として残す。
    await this.db
      .update(decisionSessions)
      .set({ decidedRestaurantId: null })
      .where(
        and(
          eq(decisionSessions.ownerId, ownerId),
          eq(decisionSessions.decidedRestaurantId, id),
        ),
      );
    await this.db
      .delete(restaurants)
      .where(and(eq(restaurants.id, id), eq(restaurants.ownerId, ownerId)));
  }

  async pickCandidates(
    filter: CandidateFilter,
    options: CandidateQueryOptions = {},
  ): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const conditions = await this.buildCandidateConditions(ownerId, filter);
    if (!conditions) {
      return [];
    }

    const query = this.db
      .select()
      .from(restaurants)
      .where(and(...conditions))
      .$dynamic();

    if (options.orderBy === "decisionPrefilter") {
      query.orderBy(...buildDecisionPrefilterOrderBy());
    }
    if (options.limit !== undefined) {
      query.limit(options.limit);
    }

    const rows = await query;

    return toRestaurantsWithTags(this.db, rows);
  }

  async countCandidates(filter: CandidateFilter): Promise<number> {
    const ownerId = await this.ownerId();
    const conditions = await this.buildCandidateConditions(ownerId, filter);
    if (!conditions) {
      return 0;
    }

    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(restaurants)
      .where(and(...conditions));
    return Number(row?.count ?? 0);
  }

  async search(
    criteria: RestaurantSearchCriteria,
    sort?: RestaurantSearchSort,
  ): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const conditions = [eq(restaurants.ownerId, ownerId), eq(restaurants.archived, 0)];
    const listCondition = await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    const nameQuery = normalizeSearchText(criteria.nameQuery);
    if (nameQuery) {
      // lower(name)を毎回計算せず、保存時に作る検索用カラムへ部分一致する。
      conditions.push(sql`instr(${restaurants.searchName}, ${nameQuery}) > 0`);
    }
    if (criteria.areaIds && criteria.areaIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyArea(criteria.areaIds);
      if (ids.length === 0) return [];
      conditions.push(inArray(restaurants.id, ids));
    }
    if (criteria.genreIds && criteria.genreIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyGenre(criteria.genreIds);
      if (ids.length === 0) return [];
      conditions.push(inArray(restaurants.id, ids));
    }
    if (criteria.budgetMax !== undefined) {
      // pickCandidatesと同じベストエフォート比較。未入力は除外しない。
      conditions.push(
        or(
          isNull(restaurants.priceRange),
          sql`CAST(${restaurants.priceRange} AS INTEGER) <= ${criteria.budgetMax}`,
        )!,
      );
    }
    if (criteria.tagIds && criteria.tagIds.length > 0) {
      const taggedIds = await this.restaurantIdsWithAnyTag(criteria.tagIds);
      if (taggedIds.length === 0) {
        return [];
      }
      conditions.push(inArray(restaurants.id, taggedIds));
    }
    if (criteria.visitedOnly) {
      conditions.push(eq(restaurants.visited, 1));
    } else if (criteria.excludeVisited) {
      conditions.push(eq(restaurants.visited, 0));
    }
    if (criteria.hallOfFameOnly) {
      conditions.push(eq(restaurants.hallOfFame, 1));
    }
    if (criteria.favoriteOnly) {
      conditions.push(eq(restaurants.favorite, 1));
    }
    conditions.push(...buildRatingRangeConditions(criteria));

    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(...conditions))
      .orderBy(...buildSearchOrderBy(sort));

    return toRestaurantsWithTags(this.db, rows);
  }

  private async restaurantIdsWithAnyTag(tagIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantTags.restaurantId })
      .from(restaurantTags)
      .where(inArray(restaurantTags.tagId, tagIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }

  private async restaurantIdsWithAnyGenre(genreIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantGenres.restaurantId })
      .from(restaurantGenres)
      .where(inArray(restaurantGenres.genreId, genreIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }

  private async restaurantIdsWithAnyArea(areaIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantAreas.restaurantId })
      .from(restaurantAreas)
      .where(inArray(restaurantAreas.areaId, areaIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }

  private async buildCandidateConditions(
    ownerId: string,
    filter: CandidateFilter,
  ): Promise<SQL[] | null> {
    const conditions: SQL[] = [eq(restaurants.ownerId, ownerId), eq(restaurants.archived, 0)];
    const listCondition = await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    // 訪問済みは既定で含む。visitedOnlyは訪問済みだけ、excludeVisitedは未訪問だけに絞る。
    // 殿堂入り指定時は既存挙動を保ち、訪問済み除外を適用しない(殿堂入りは訪問済みが前提)。
    if (filter.visitedOnly) {
      conditions.push(eq(restaurants.visited, 1));
    } else if (filter.excludeVisited && !filter.hallOfFame) {
      conditions.push(eq(restaurants.visited, 0));
    }
    if (filter.hallOfFame) {
      conditions.push(eq(restaurants.hallOfFame, 1));
    }
    if (filter.favoriteOnly) {
      conditions.push(eq(restaurants.favorite, 1));
    }
    if (filter.areaIds && filter.areaIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyArea(filter.areaIds);
      if (ids.length === 0) return null;
      conditions.push(inArray(restaurants.id, ids));
    }
    if (filter.genreIds && filter.genreIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyGenre(filter.genreIds);
      if (ids.length === 0) return null;
      conditions.push(inArray(restaurants.id, ids));
    }
    if (filter.budgetMax !== undefined) {
      // price_rangeは自由文字列(例"3000円")のため先頭の数値をベストエフォートで抽出する
      // (SQLiteのCASTは先頭の数値以外を無視する)。未入力/数値化できない場合は除外しない
      // (メタデータ欠損を通常ケースとして扱う)。
      conditions.push(
        or(
          isNull(restaurants.priceRange),
          sql`CAST(${restaurants.priceRange} AS INTEGER) <= ${filter.budgetMax}`,
        )!,
      );
    }
    if (filter.tagIds && filter.tagIds.length > 0) {
      const taggedIds = await this.restaurantIdsWithAnyTag(filter.tagIds);
      if (taggedIds.length === 0) {
        return null;
      }
      conditions.push(inArray(restaurants.id, taggedIds));
    }
    conditions.push(...buildRatingRangeConditions(filter));
    return conditions;
  }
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

/**
 * 探すタブのソート句 (docs/specs/search-tab.md #ソート)。既定は更新日時の降順。
 * 予算(price_range)は先頭数値のベストエフォート解釈、最終訪問日とあわせて
 * 未設定行は昇降順に関わらず末尾へ置く。同値・同時刻の並びを安定させるため
 * 末尾に更新日時降順のタイブレークを付ける。
 */
function buildSearchOrderBy(sort?: RestaurantSearchSort): SQL[] {
  const direction = sort?.direction === "asc" ? asc : desc;
  switch (sort?.key) {
    case "createdAt":
      return [direction(restaurants.createdAt)];
    case "desireLevel":
      return [direction(restaurants.desireLevel), desc(restaurants.updatedAt)];
    case "personalRating":
      return [direction(restaurants.personalRating), desc(restaurants.updatedAt)];
    case "budget":
      return [
        sql`${restaurants.priceRange} IS NULL`,
        direction(sql`CAST(${restaurants.priceRange} AS INTEGER)`),
        desc(restaurants.updatedAt),
      ];
    case "lastVisitedAt":
      return [
        sql`${restaurants.lastVisitedAt} IS NULL`,
        direction(restaurants.lastVisitedAt),
        desc(restaurants.updatedAt),
      ];
    case "updatedAt":
    default:
      return [direction(restaurants.updatedAt)];
  }
}

function buildDecisionPrefilterOrderBy(): SQL[] {
  return [
    desc(restaurants.hallOfFame),
    desc(restaurants.desireLevel),
    desc(restaurants.favorite),
    desc(restaurants.personalRating),
    // 未提案(NULL)を先にし、提案済みは古いものから戻す。
    sql`${restaurants.lastSuggestedAt} IS NOT NULL`,
    asc(restaurants.lastSuggestedAt),
    asc(restaurants.createdAt),
  ];
}

function normalizeSearchText(value: string | undefined): string {
  return (value ?? "").normalize("NFKC").trim().toLocaleLowerCase();
}

function safeNormalizeUrl(sourceUrl: string | undefined): string | undefined {
  if (!sourceUrl) {
    return undefined;
  }
  try {
    return normalizeUrl(sourceUrl);
  } catch {
    return undefined;
  }
}
