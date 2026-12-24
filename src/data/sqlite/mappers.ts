import { parseSmartRule } from "@/domain/smartList";
import { asc, eq, inArray } from "drizzle-orm";

import type {
  Area,
  DecisionCandidate,
  DecisionSession,
  Genre,
  Restaurant,
  RestaurantList,
  Tag,
  UserSettings,
  Visit,
} from "@/domain/models";

import { isPinActive, type PinColor, type PinReleaseKind, type PinType, type RestaurantPin } from "@/domain/pins";

import type { RestaurantPhoto } from "@/domain/photos";
import { parseUrlLabels } from "@/domain/urlLabels";

import type { db as Database } from "./client";
import { loadPhotosByRestaurantId } from "./photoRows";
import {
  areas,
  decisionCandidates,
  decisionSessions,
  genres,
  lists,
  pinTypes,
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantPins,
  restaurantTags,
  restaurants,
  tags,
  userSettings,
  visits,
} from "./schema";
import { resolveImagePath } from "./imagePath";
import { nowIso } from "./util";

/**
 * DB行(snake_case) ↔ ドメイン型(camelCase)の変換 (docs/standards/coding.md #命名)。
 * 複数Repositoryから使う変換のみここに集約する。
 */

type RestaurantRow = typeof restaurants.$inferSelect;
type TagRow = typeof tags.$inferSelect;
type GenreRow = typeof genres.$inferSelect;
type AreaRow = typeof areas.$inferSelect;
type ListRow = typeof lists.$inferSelect;
type VisitRow = typeof visits.$inferSelect;
type UserSettingsRow = typeof userSettings.$inferSelect;
type DecisionSessionRow = typeof decisionSessions.$inferSelect;
type DecisionCandidateRow = typeof decisionCandidates.$inferSelect;

export function toTag(row: TagRow): Tag {
  return {
    id: row.id,
    name: row.name,
    category: row.category as Tag["category"],
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    isSystem: row.isSystem === 1,
  };
}

export function toGenre(row: GenreRow): Genre {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    isSystem: row.isSystem === 1,
  };
}

export function toArea(row: AreaRow): Area {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    isSystem: row.isSystem === 1,
  };
}

export function toList(row: ListRow): RestaurantList {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    ...(row.rule !== null && { smart: parseSmartRule(row.rule) }),
  };
}

export function toPinType(row: typeof pinTypes.$inferSelect): PinType {
  return {
    id: row.id,
    name: row.name,
    color: row.color as PinColor,
    icon: row.icon,
    sortOrder: row.sortOrder,
  };
}

export function toRestaurant(
  row: RestaurantRow,
  restaurantTagsList: Tag[],
  restaurantGenresList: Genre[] = [],
  restaurantAreasList: Area[] = [],
  restaurantListsList: RestaurantList[] = [],
  pins: RestaurantPin[] = [],
  photos: RestaurantPhoto[] = [],
): Restaurant {
  // 期限を過ぎた通常ピンは、行を書き換えなくても外れた扱いにする。
  const pinnedAt = isPinActive(row.pinExpiresAt, nowIso()) ? row.pinnedAt : null;
  return {
    id: row.id,
    name: row.name,
    sourceUrl: row.sourceUrl ?? undefined,
    extraUrls: row.extraUrls ? (JSON.parse(row.extraUrls) as string[]) : undefined,
    sourceType: row.sourceType as Restaurant["sourceType"],
    normalizedUrl: row.normalizedUrl ?? undefined,
    urlLabels: row.urlLabels ? parseUrlLabels(JSON.parse(row.urlLabels)) : undefined,
    thumbnailUrl: resolveImagePath(row.thumbnailUrl ?? undefined),
    photos,
    nickname: row.nickname ?? undefined,
    emoji: row.emoji ?? undefined,
    nearestStation: row.nearestStation ?? undefined,
    address: row.address ?? undefined,
    priceRange: row.priceRange ?? undefined,
    memo: row.memo ?? undefined,
    phone: row.phone ?? undefined,
    businessStatus: (row.businessStatus as Restaurant["businessStatus"]) ?? undefined,
    pinnedAt: pinnedAt ?? undefined,
    pinRelease:
      pinnedAt && row.pinReleaseKind
        ? {
            kind: row.pinReleaseKind as PinReleaseKind,
            expiresAt: row.pinExpiresAt ?? undefined,
          }
        : undefined,
    pins,
    desireLevel: row.desireLevel,
    favorite: row.favorite === 1,
    personalRating: row.personalRating,
    hallOfFame: row.hallOfFame === 1,
    visited: row.visited === 1,
    visitCount: row.visitCount,
    archived: row.archived === 1,
    genres: restaurantGenresList,
    areas: restaurantAreasList,
    lists: restaurantListsList,
    tags: restaurantTagsList,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    lastSuggestedAt: row.lastSuggestedAt ?? undefined,
    lastVisitedAt: row.lastVisitedAt ?? undefined,
  };
}

/** restaurant_tags/tagsを1クエリでまとめて引き、restaurantId毎にグループ化する(N+1回避)。 */
export async function loadTagsByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, Tag[]>> {
  const grouped = new Map<string, Tag[]>();
  if (restaurantIds.length === 0) {
    return grouped;
  }
  const rows = await db
    .select({ restaurantId: restaurantTags.restaurantId, tag: tags })
    .from(restaurantTags)
    .innerJoin(tags, eq(restaurantTags.tagId, tags.id))
    .where(inArray(restaurantTags.restaurantId, restaurantIds));

  for (const row of rows) {
    const list = grouped.get(row.restaurantId) ?? [];
    list.push(toTag(row.tag));
    grouped.set(row.restaurantId, list);
  }
  return grouped;
}

/** restaurant_genres/genresを1クエリでまとめて引き、restaurantId毎にグループ化する(N+1回避)。 */
export async function loadGenresByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, Genre[]>> {
  const grouped = new Map<string, Genre[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select({ restaurantId: restaurantGenres.restaurantId, genre: genres })
    .from(restaurantGenres)
    .innerJoin(genres, eq(restaurantGenres.genreId, genres.id))
    .where(inArray(restaurantGenres.restaurantId, restaurantIds));
  for (const row of rows) {
    const list = grouped.get(row.restaurantId) ?? [];
    list.push(toGenre(row.genre));
    grouped.set(row.restaurantId, list);
  }
  return grouped;
}

/** restaurant_areas/areasを1クエリでまとめて引き、restaurantId毎にグループ化する(N+1回避)。 */
export async function loadAreasByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, Area[]>> {
  const grouped = new Map<string, Area[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select({ restaurantId: restaurantAreas.restaurantId, area: areas })
    .from(restaurantAreas)
    .innerJoin(areas, eq(restaurantAreas.areaId, areas.id))
    .where(inArray(restaurantAreas.restaurantId, restaurantIds));
  for (const row of rows) {
    const list = grouped.get(row.restaurantId) ?? [];
    list.push(toArea(row.area));
    grouped.set(row.restaurantId, list);
  }
  return grouped;
}

/** restaurant_lists/listsを1クエリでまとめて引き、restaurantId毎にグループ化する(N+1回避)。 */
export async function loadListsByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, RestaurantList[]>> {
  const grouped = new Map<string, RestaurantList[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select({ restaurantId: restaurantLists.restaurantId, list: lists })
    .from(restaurantLists)
    .innerJoin(lists, eq(restaurantLists.listId, lists.id))
    .where(inArray(restaurantLists.restaurantId, restaurantIds));
  for (const row of rows) {
    const entries = grouped.get(row.restaurantId) ?? [];
    entries.push(toList(row.list));
    grouped.set(row.restaurantId, entries);
  }
  return grouped;
}

/** いま有効な色付きピン。種類の並び順で返す。 */
export async function loadPinsByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, RestaurantPin[]>> {
  const grouped = new Map<string, RestaurantPin[]>();
  if (restaurantIds.length === 0) return grouped;
  const now = nowIso();
  const rows = await db
    .select({ pin: restaurantPins, type: pinTypes })
    .from(restaurantPins)
    .innerJoin(pinTypes, eq(restaurantPins.pinTypeId, pinTypes.id))
    .where(inArray(restaurantPins.restaurantId, restaurantIds))
    .orderBy(asc(pinTypes.sortOrder), asc(pinTypes.createdAt), asc(pinTypes.id));
  for (const { pin, type } of rows) {
    if (!isPinActive(pin.expiresAt, now)) continue;
    const entries = grouped.get(pin.restaurantId) ?? [];
    entries.push({
      type: toPinType(type),
      pinnedAt: pin.pinnedAt,
      release: {
        kind: pin.releaseKind as PinReleaseKind,
        expiresAt: pin.expiresAt ?? undefined,
      },
    });
    grouped.set(pin.restaurantId, entries);
  }
  return grouped;
}

export async function toRestaurantsWithTags(
  db: typeof Database,
  rows: RestaurantRow[],
): Promise<Restaurant[]> {
  const ids = rows.map((row) => row.id);
  const [tagsMap, genresMap, areasMap, listsMap, pinsMap, photosMap] = await Promise.all([
    loadTagsByRestaurantId(db, ids),
    loadGenresByRestaurantId(db, ids),
    loadAreasByRestaurantId(db, ids),
    loadListsByRestaurantId(db, ids),
    loadPinsByRestaurantId(db, ids),
    loadPhotosByRestaurantId(db, ids),
  ]);
  return rows.map((row) =>
    toRestaurant(
      row,
      tagsMap.get(row.id) ?? [],
      genresMap.get(row.id) ?? [],
      areasMap.get(row.id) ?? [],
      listsMap.get(row.id) ?? [],
      pinsMap.get(row.id) ?? [],
      photosMap.get(row.id) ?? [],
    ),
  );
}

export async function toRestaurantWithTags(
  db: typeof Database,
  row: RestaurantRow,
): Promise<Restaurant> {
  const [restaurant] = await toRestaurantsWithTags(db, [row]);
  return restaurant;
}

export function toVisit(row: VisitRow): Visit {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    decisionSessionId: row.decisionSessionId ?? undefined,
    visitedAt: row.visitedAt,
    rating: row.rating ?? undefined,
    memo: row.memo ?? undefined,
    companion: row.companion ?? undefined,
    revisit: (row.revisit as Visit["revisit"]) ?? undefined,
    photoUri: resolveImagePath(row.photoUri ?? undefined),
    createdAt: row.createdAt,
  };
}

export function toUserSettings(row: UserSettingsRow): UserSettings {
  return {
    notificationsEnabled: row.notificationsEnabled === 1,
    notifyTimes: row.notifyTimes ? (JSON.parse(row.notifyTimes) as string[]) : undefined,
    notifyMaxPerDay: row.notifyMaxPerDay,
    resurfaceAfterDays: row.resurfaceAfterDays,
    notifPermissionStatus: row.notifPermissionStatus as UserSettings["notifPermissionStatus"],
    proEntitlement: row.proEntitlement === 1,
  };
}

export function toDecisionCandidate(row: DecisionCandidateRow): DecisionCandidate {
  return {
    id: row.id,
    sessionId: row.sessionId,
    restaurantId: row.restaurantId,
    score: row.score ?? undefined,
    rank: row.rank ?? undefined,
    swipeResult: (row.swipeResult as DecisionCandidate["swipeResult"]) ?? undefined,
    tally: row.tally,
  };
}

export function toDecisionSession(
  row: DecisionSessionRow,
  candidates: DecisionCandidate[],
): DecisionSession {
  return {
    id: row.id,
    mode: row.mode as DecisionSession["mode"],
    status: row.status as DecisionSession["status"],
    filters: row.filters ? JSON.parse(row.filters) : undefined,
    participantCount: row.participantCount ?? undefined,
    decidedRestaurantId: row.decidedRestaurantId ?? undefined,
    recordPromptDismissedAt: row.recordPromptDismissedAt ?? undefined,
    createdAt: row.createdAt,
    completedAt: row.completedAt ?? undefined,
    origin: (row.origin as DecisionSession["origin"]) ?? undefined,
    drawMethod: (row.drawMethod as DecisionSession["drawMethod"]) ?? undefined,
    drawCount: row.drawCount ?? undefined,
    replacesSessionId: row.replacesSessionId ?? undefined,
    undoneAt: row.undoneAt ?? undefined,
    candidates,
  };
}

export async function loadDecisionSession(
  db: typeof Database,
  row: DecisionSessionRow,
): Promise<DecisionSession> {
  const candidateRows = await db
    .select()
    .from(decisionCandidates)
    .where(eq(decisionCandidates.sessionId, row.id));
  return toDecisionSession(
    row,
    candidateRows.map((candidateRow) => toDecisionCandidate(candidateRow)),
  );
}
