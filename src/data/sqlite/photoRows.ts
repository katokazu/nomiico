import { asc, eq, inArray } from "drizzle-orm";

import { toPhoto, type RestaurantPhoto } from "@/domain/photos";

import type { db as Database } from "./client";
import { resolveImagePath, toStoredImagePath } from "./imagePath";
import { restaurantPhotos, restaurants } from "./schema";
import { newId } from "./util";

/**
 * 店舗写真の読み書き。並びの先頭が表紙で、restaurants.thumbnail_url はその写し。
 * 2つがずれないよう、写真を変えるときは必ず writePhotos を通す。
 */
export async function loadPhotosByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, RestaurantPhoto[]>> {
  const grouped = new Map<string, RestaurantPhoto[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select()
    .from(restaurantPhotos)
    .where(inArray(restaurantPhotos.restaurantId, restaurantIds))
    .orderBy(asc(restaurantPhotos.sortOrder), asc(restaurantPhotos.id));
  for (const row of rows) {
    const photos = grouped.get(row.restaurantId) ?? [];
    photos.push(toPhoto(resolveImagePath(row.path)!, row.focusX, row.focusY));
    grouped.set(row.restaurantId, photos);
  }
  return grouped;
}

export async function writePhotos(
  db: typeof Database,
  restaurantId: string,
  photos: RestaurantPhoto[],
): Promise<void> {
  const rows = photoRows(restaurantId, photos);
  await db.delete(restaurantPhotos).where(eq(restaurantPhotos.restaurantId, restaurantId));
  if (rows.length > 0) await db.insert(restaurantPhotos).values(rows);
  await db
    .update(restaurants)
    .set({ thumbnailUrl: rows[0]?.path ?? null })
    .where(eq(restaurants.id, restaurantId));
}

export function photoRows(
  restaurantId: string,
  photos: RestaurantPhoto[],
): (typeof restaurantPhotos.$inferInsert)[] {
  const seen = new Set<string>();
  return photos
    .map((photo) => ({ ...photo, path: toStoredImagePath(photo.uri) }))
    .filter((photo) => !!photo.path && !seen.has(photo.path) && seen.add(photo.path))
    .map(({ path, focusX, focusY }, sortOrder) => ({
      id: newId(),
      restaurantId,
      path: path!,
      sortOrder,
      focusX,
      focusY,
    }));
}
