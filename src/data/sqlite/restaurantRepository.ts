import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type { HomeRestaurantKind, RestaurantRepository } from "@/data/repository";
import type {
  CandidateFilter,
  CandidateQueryOptions,
  ListQuery,
  Restaurant,
  RestaurantSearchCriteria,
  RestaurantSearchSort,
  SaveRestaurantInput,
} from "@/domain/models";
import { NORMAL_PIN_ID, type PinCounts } from "@/domain/pins";
import { replaceCover, toPhoto } from "@/domain/photos";
import { buildSearchText, normalizeSearchText } from "@/domain/searchText";
import { tryNormalizeUrl } from "@/domain/urlNormalize";

import type { db as Database } from "./client";
import { liveRestaurant } from "./conditions";
import {
  buildCandidateFilterConditions,
  buildKeywordCondition,
  buildPinCondition,
  buildSmartListConditions,
  colorPinActive,
  normalPinActive,
} from "./criteriaConditions";
import type { ActiveListProvider } from "./listRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import {
  decisionSessions,
  restaurantLists,
  restaurantPins,
  restaurantTags,
  restaurants,
} from "./schema";
import { toRestaurant, toRestaurantsWithTags, toRestaurantWithTags } from "./mappers";
import { writePhotos } from "./photoRows";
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
    private readonly activeList: ActiveListProvider = async () => null,
  ) {}

  /** いま選んでいるリストの店だけに絞る条件。「すべて」なら null。 */
  private async activeListCondition(): Promise<SQL | null> {
    const list = await this.activeList();
    if (!list) return null;
    if (list.smart) {
      const ownerId = await this.ownerId();
      const conditions = await buildSmartListConditions(this.db, ownerId, list.smart, new Date());
      return and(...conditions) ?? null;
    }
    return sql`EXISTS (SELECT 1 FROM ${restaurantLists} WHERE ${restaurantLists.restaurantId} = ${restaurants.id} AND ${restaurantLists.listId} = ${list.id})`;
  }

  async isInActiveList(id: string): Promise<boolean> {
    const condition = await this.activeListCondition();
    if (!condition) return true;
    const rows = await this.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.id, id), liveRestaurant(await this.ownerId()), condition));
    return rows.length > 0;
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
        normalizedUrl: tryNormalizeUrl(input.sourceUrl),
        thumbnailUrl: toStoredImagePath(input.thumbnailUrl),
        desireLevel: input.desireLevel ?? 3,
        createdAt: input.createdAt ?? now,
        updatedAt: now,
      })
      .returning();

    if (!input.thumbnailUrl) return toRestaurant(row, []);
    await writePhotos(this.db, id, [toPhoto(input.thumbnailUrl)]);
    return toRestaurantWithTags(this.db, row);
  }

  async findById(id: string): Promise<Restaurant | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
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
      .where(and(liveRestaurant(ownerId), inArray(restaurants.id, ids)));
    // タグ/ジャンル/エリアは件数によらず3クエリで解決する。
    return toRestaurantsWithTags(this.db, rows);
  }

  async findByNormalizedUrl(normalizedUrl: string): Promise<Restaurant | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(and(liveRestaurant(ownerId), eq(restaurants.normalizedUrl, normalizedUrl)));
    if (row) {
      return toRestaurantWithTags(this.db, row);
    }
    // 追加URLは原文のJSON配列で持つため、比べる側で正規化する。
    const extras = await this.db
      .select({ id: restaurants.id, extraUrls: restaurants.extraUrls })
      .from(restaurants)
      .where(and(liveRestaurant(ownerId), isNotNull(restaurants.extraUrls)))
      .orderBy(asc(restaurants.createdAt), asc(restaurants.id));
    const match = extras.find((entry) =>
      parseUrlList(entry.extraUrls).some((url) => tryNormalizeUrl(url) === normalizedUrl),
    );
    return match ? this.findById(match.id) : null;
  }

  async findByName(name: string): Promise<Restaurant[]> {
    const key = normalizeSearchText(name);
    if (!key) return [];
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(liveRestaurant(ownerId), eq(restaurants.searchName, key)))
      .orderBy(asc(restaurants.createdAt), asc(restaurants.id));
    return toRestaurantsWithTags(this.db, rows);
  }

  async list(query: ListQuery): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const conditions = [liveRestaurant(ownerId)];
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
      values.normalizedUrl = tryNormalizeUrl(patch.sourceUrl) ?? null;
    }
    if ("extraUrls" in patch) {
      values.extraUrls =
        patch.extraUrls && patch.extraUrls.length > 0 ? JSON.stringify(patch.extraUrls) : null;
    }
    // 任意メタ(画像/住所/予算)はキーが渡されたら値で上書きし、undefinedならNULLへ
    // 戻す。編集フォームで「削除/未選択に戻す」を成立させるため(lastSuggestedAtと同じ規約)。
    if ("urlLabels" in patch) {
      values.urlLabels = patch.urlLabels ? JSON.stringify(patch.urlLabels) : null;
    }
    if ("nickname" in patch) {
      values.nickname = patch.nickname ?? null;
      values.searchNickname = normalizeSearchText(patch.nickname);
    }
    if ("emoji" in patch) values.emoji = patch.emoji ?? null;
    if (patch.nearestStation !== undefined) values.nearestStation = patch.nearestStation;
    if ("address" in patch) values.address = patch.address ?? null;
    if ("priceRange" in patch) values.priceRange = patch.priceRange ?? null;
    if ("memo" in patch) values.memo = patch.memo ?? null;
    if ("phone" in patch) values.phone = patch.phone ?? null;
    if ("businessStatus" in patch) values.businessStatus = patch.businessStatus ?? null;
    if ("address" in patch || "memo" in patch) {
      values.searchText = await this.nextSearchText(id, ownerId, patch);
    }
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
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
    if ("photos" in patch || "thumbnailUrl" in patch) {
      const current = await this.findById(id);
      if (!current) throw new Error(`restaurant not found: ${id}`);
      // photos を渡せば全体を、thumbnailUrl だけなら表紙を差し替える。
      await writePhotos(
        this.db,
        id,
        patch.photos ?? replaceCover(current.photos ?? [], patch.thumbnailUrl),
      );
    }

    const updated = await this.findById(id);
    if (!updated) {
      throw new Error(`restaurant not found: ${id}`);
    }
    return updated;
  }

  /** 住所・メモの片方だけが変わっても、もう片方と合わせて検索用本文を作り直す。 */
  private async nextSearchText(
    id: string,
    ownerId: string,
    patch: Partial<Restaurant>,
  ): Promise<string> {
    const [current] = await this.db
      .select({ address: restaurants.address, memo: restaurants.memo })
      .from(restaurants)
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
    return buildSearchText({
      address: "address" in patch ? patch.address : current?.address,
      memo: "memo" in patch ? patch.memo : current?.memo,
    });
  }

  async listArchived(): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(liveRestaurant(ownerId), eq(restaurants.archived, 1)))
      .orderBy(desc(restaurants.updatedAt), asc(restaurants.id));
    return toRestaurantsWithTags(this.db, rows);
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .update(restaurants)
      .set({ favorite: favorite ? 1 : 0 })
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
  }

  private async pinnedConditions(pinIds?: string[]): Promise<SQL[]> {
    const now = nowIso();
    const conditions: SQL[] = [
      liveRestaurant(await this.ownerId()),
      eq(restaurants.archived, 0),
      pinIds
        ? buildPinCondition(this.db, pinIds, now)
        : or(normalPinActive(now), exists(this.activeColorPins(now)))!,
    ];
    const listCondition = await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    return conditions;
  }

  private activeColorPins(now: string) {
    return this.db
      .select({ pinnedAt: restaurantPins.pinnedAt })
      .from(restaurantPins)
      .where(and(eq(restaurantPins.restaurantId, restaurants.id), colorPinActive(now)));
  }

  async listPinned(pinIds?: string[]): Promise<Restaurant[]> {
    if (pinIds?.length === 0) return [];
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(...(await this.pinnedConditions(pinIds))));
    const matched = await toRestaurantsWithTags(this.db, rows);
    // 選んだ種類の中で最も新しく付けた日時の順。同時刻は ID で固定する。
    const latest = (restaurant: Restaurant) =>
      [
        !pinIds || pinIds.includes(NORMAL_PIN_ID) ? restaurant.pinnedAt : undefined,
        ...(restaurant.pins ?? [])
          .filter((pin) => !pinIds || pinIds.includes(pin.type.id))
          .map((pin) => pin.pinnedAt),
      ]
        .filter((at): at is string => !!at)
        .sort()
        .at(-1) ?? "";
    return matched
      .map((restaurant) => ({ restaurant, at: latest(restaurant) }))
      .sort((a, b) =>
        a.at === b.at
          ? a.restaurant.id.localeCompare(b.restaurant.id)
          : b.at.localeCompare(a.at),
      )
      .map(({ restaurant }) => restaurant);
  }

  async countPinned(): Promise<PinCounts> {
    const now = nowIso();
    const conditions = await this.pinnedConditions();
    const [[row], byType] = await Promise.all([
      this.db
        .select({
          all: sql<number>`count(*)`,
          normal: sql<number>`coalesce(sum(CASE WHEN ${normalPinActive(now)} THEN 1 ELSE 0 END), 0)`,
        })
        .from(restaurants)
        .where(and(...conditions)),
      this.db
        .select({ typeId: restaurantPins.pinTypeId, count: sql<number>`count(*)` })
        .from(restaurantPins)
        .innerJoin(restaurants, eq(restaurantPins.restaurantId, restaurants.id))
        .where(and(...conditions, colorPinActive(now)))
        .groupBy(restaurantPins.pinTypeId),
    ]);
    return {
      all: Number(row?.all ?? 0),
      byPinId: {
        [NORMAL_PIN_ID]: Number(row?.normal ?? 0),
        ...Object.fromEntries(byType.map(({ typeId, count }) => [typeId, Number(count)])),
      },
    };
  }

  async listForHome(kind: HomeRestaurantKind, limit: number): Promise<Restaurant[]> {
    const conditions = [liveRestaurant(await this.ownerId()), eq(restaurants.archived, 0)];
    const listCondition = await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    if (kind === "recentlyVisited") conditions.push(isNotNull(restaurants.lastVisitedAt));
    const column = kind === "recentlyVisited" ? restaurants.lastVisitedAt : restaurants.createdAt;
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(...conditions))
      .orderBy(desc(column), asc(restaurants.id))
      .limit(limit);
    return toRestaurantsWithTags(this.db, rows);
  }

  async setArchived(id: string, archived: boolean): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .update(restaurants)
      .set({ archived: archived ? 1 : 0, updatedAt: nowIso() })
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
  }

  async getRegistrationStats(
    since?: string,
  ): Promise<{ firstCreatedAt?: string; createdSince: number }> {
    const [row] = await this.db
      .select({
        first: sql<string | null>`min(${restaurants.createdAt})`,
        createdSince: sql<number>`coalesce(sum(${restaurants.createdAt} > ${since ?? ""}), 0)`,
      })
      .from(restaurants)
      .where(liveRestaurant(await this.ownerId()));
    return { firstCreatedAt: row.first ?? undefined, createdSince: row.createdSince };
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
      .where(and(eq(restaurants.id, id), liveRestaurant(ownerId)));
  }

  async pickCandidates(
    filter: CandidateFilter,
    options: CandidateQueryOptions = {},
  ): Promise<Restaurant[]> {
    const ownerId = await this.ownerId();
    const conditions = await this.buildCandidateConditions(ownerId, filter, options);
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

  async countCandidates(
    filter: CandidateFilter,
    options: Pick<CandidateQueryOptions, "restaurantIds" | "excludeIds"> = {},
  ): Promise<number> {
    const ownerId = await this.ownerId();
    const conditions = await this.buildCandidateConditions(ownerId, filter, options);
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
    options: { ignoreActiveList?: boolean } = {},
  ): Promise<Restaurant[]> {
    const rows = await this.db
      .select()
      .from(restaurants)
      .where(and(...(await this.searchConditions(criteria, options))))
      .orderBy(...buildSearchOrderBy(sort));
    return toRestaurantsWithTags(this.db, rows);
  }

  async countSearch(criteria: RestaurantSearchCriteria): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(restaurants)
      .where(and(...(await this.searchConditions(criteria))));
    return Number(row?.count ?? 0);
  }

  private async searchConditions(
    criteria: RestaurantSearchCriteria,
    options: { ignoreActiveList?: boolean } = {},
  ): Promise<SQL[]> {
    const ownerId = await this.ownerId();
    const conditions = [liveRestaurant(ownerId), eq(restaurants.archived, 0)];
    const listCondition = options.ignoreActiveList ? undefined : await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    const keyword = await buildKeywordCondition(this.db, ownerId, criteria);
    if (keyword) conditions.push(keyword);
    const { hallOfFameOnly, ...filter } = criteria;
    if (hallOfFameOnly) conditions.push(eq(restaurants.hallOfFame, 1));
    conditions.push(...buildCandidateFilterConditions(this.db, ownerId, filter, new Date()));
    return conditions;
  }

  private async restaurantIdsWithAnyTag(tagIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantTags.restaurantId })
      .from(restaurantTags)
      .where(inArray(restaurantTags.tagId, tagIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }

  private async buildCandidateConditions(
    ownerId: string,
    filter: CandidateFilter,
    scope: Pick<CandidateQueryOptions, "restaurantIds" | "excludeIds"> = {},
  ): Promise<SQL[] | null> {
    // 閉業・休業の店は、決定・今日の一店・通知・ウィジェットのどれにも出さない(C6)。
    const conditions: SQL[] = [
      liveRestaurant(ownerId),
      eq(restaurants.archived, 0),
      isNull(restaurants.businessStatus),
    ];
    if (scope.restaurantIds) {
      if (scope.restaurantIds.length === 0) return null;
      conditions.push(inArray(restaurants.id, scope.restaurantIds));
    }
    if (scope.excludeIds && scope.excludeIds.length > 0) {
      conditions.push(notInArray(restaurants.id, scope.excludeIds));
    }
    const listCondition = await this.activeListCondition();
    if (listCondition) conditions.push(listCondition);
    conditions.push(...buildCandidateFilterConditions(this.db, ownerId, filter, new Date()));
    return conditions;
  }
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

function parseUrlList(json: string | null): string[] {
  return json ? (JSON.parse(json) as string[]) : [];
}
