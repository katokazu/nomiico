import { and, asc, eq, isNotNull } from "drizzle-orm";

import type { ImageReferenceRepository } from "@/data/repository";
import type { ImageReference } from "@/domain/models";
import { parsePhotos, toPhoto, type RestaurantPhoto } from "@/domain/photos";

import type { db as Database } from "./client";
import { toStoredImagePath } from "./imagePath";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { loadPhotosByRestaurantId, writePhotos } from "./photoRows";
import { drafts, restaurantPhotos, restaurants, visits } from "./schema";
import { nowIso } from "./util";

/**
 * 画像を参照している値の一覧 (docs/specs/choice-and-visit.md U7)。
 * 端末の画像フォルダは所有者で分かれていないため、listAll はほかの所有者の行も含めて返す。
 * 画像の列を増やしたら、ここにも加えること(漏れると使用中の画像が整理の対象になる)。
 */
export class SqliteImageReferenceRepository implements ImageReferenceRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listAll(): Promise<string[]> {
    const sources = [
      [restaurants, restaurants.thumbnailUrl],
      [restaurantPhotos, restaurantPhotos.path],
      [visits, visits.photoUri],
      [drafts, drafts.imagePath],
    ] as const;
    const uris: string[] = [];
    for (const [table, column] of sources) {
      const rows = await this.db.select({ uri: column }).from(table).where(isNotNull(column));
      uris.push(...rows.map((row) => row.uri as string));
    }
    const forms = await this.db
      .select({ data: drafts.formData })
      .from(drafts)
      .where(isNotNull(drafts.formData));
    uris.push(...forms.flatMap(({ data }) => formPhotos(data).map((photo) => photo.uri)));
    // 表紙は restaurants と restaurant_photos の両方にある。
    return [...new Set(uris)];
  }

  async listReferences(): Promise<ImageReference[]> {
    const ownerId = await this.ownerId();
    const shopRows = await this.db
      .select({
        id: restaurants.id,
        name: restaurants.name,
        path: restaurantPhotos.path,
        deletedAt: restaurants.deletedAt,
      })
      .from(restaurantPhotos)
      .innerJoin(restaurants, eq(restaurantPhotos.restaurantId, restaurants.id))
      .where(eq(restaurants.ownerId, ownerId))
      .orderBy(asc(restaurantPhotos.sortOrder), asc(restaurantPhotos.id));
    const visitRows = await this.db
      .select({
        id: visits.id,
        name: restaurants.name,
        path: visits.photoUri,
        at: visits.visitedAt,
        deletedAt: visits.deletedAt,
      })
      .from(visits)
      .innerJoin(restaurants, eq(visits.restaurantId, restaurants.id))
      .where(and(eq(visits.ownerId, ownerId), isNotNull(visits.photoUri)));
    const draftRows = await this.db
      .select({
        id: drafts.id,
        memo: drafts.memo,
        path: drafts.imagePath,
        form: drafts.formData,
        at: drafts.createdAt,
      })
      .from(drafts)
      .where(eq(drafts.ownerId, ownerId));
    return [
      ...shopRows.map((row) => ({
        kind: "restaurant" as const,
        id: row.id,
        title: row.name,
        path: row.path!,
        inTrash: !!row.deletedAt,
      })),
      ...visitRows.map((row) => ({
        kind: "visit" as const,
        id: row.id,
        title: row.name,
        at: row.at,
        path: row.path!,
        inTrash: !!row.deletedAt,
      })),
      ...draftRows.flatMap((row) =>
        [row.path, ...formPhotos(row.form).map((photo) => photo.uri)]
          .filter((path) => path !== null)
          .map((path) => ({
            kind: "draft" as const,
            id: row.id,
            title: row.memo?.split("\n")[0] || "あとで整理",
            at: row.at,
            path,
            inTrash: false,
          })),
      ),
    ];
  }

  async replaceReference(reference: ImageReference, uri: string | undefined): Promise<boolean> {
    const ownerId = await this.ownerId();
    const path = toStoredImagePath(uri) ?? null;
    if (reference.kind === "restaurant") {
      return this.replaceRestaurantPhoto(ownerId, reference, uri);
    }
    // 一覧を開いているあいだに別の写真へ差し替わっていたら、上書きしない。
    const updated =
      reference.kind === "visit"
          ? await this.db
              .update(visits)
              .set({ photoUri: path })
              .where(
                and(
                  eq(visits.id, reference.id),
                  eq(visits.ownerId, ownerId),
                  eq(visits.photoUri, reference.path),
                ),
              )
              .returning({ id: visits.id })
          : await this.db
              .update(drafts)
              .set({ imagePath: path, updatedAt: nowIso() })
              .where(
                and(
                  eq(drafts.id, reference.id),
                  eq(drafts.ownerId, ownerId),
                  eq(drafts.imagePath, reference.path),
                ),
              )
              .returning({ id: drafts.id });
    if (updated.length > 0 || reference.kind !== "draft") return updated.length > 0;
    return this.replaceDraftExtra(ownerId, reference, path);
  }

  /** 下書きの2枚目以降の写真。 */
  private async replaceDraftExtra(
    ownerId: string,
    reference: ImageReference,
    path: string | null,
  ): Promise<boolean> {
    const owned = and(eq(drafts.id, reference.id), eq(drafts.ownerId, ownerId));
    const [row] = await this.db.select({ data: drafts.formData }).from(drafts).where(owned);
    const photos = formPhotos(row?.data ?? null);
    if (!photos.some((photo) => photo.uri === reference.path)) return false;
    const next = photos.flatMap((photo) =>
      photo.uri !== reference.path ? [photo] : path ? [toPhoto(path)] : [],
    );
    await this.db
      .update(drafts)
      .set({
        formData: JSON.stringify({ ...JSON.parse(row.data!), photos: next }),
        updatedAt: nowIso(),
      })
      .where(owned);
    return true;
  }

  /** 店舗写真は順番を保って差し替える。外したら、残る先頭が表紙になる。 */
  private async replaceRestaurantPhoto(
    ownerId: string,
    reference: ImageReference,
    uri: string | undefined,
  ): Promise<boolean> {
    const [shop] = await this.db
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(and(eq(restaurants.id, reference.id), eq(restaurants.ownerId, ownerId)));
    const photos = (await loadPhotosByRestaurantId(this.db, [reference.id])).get(reference.id) ?? [];
    const index = photos.findIndex((photo) => toStoredImagePath(photo.uri) === reference.path);
    if (!shop || index < 0) return false;
    await writePhotos(
      this.db,
      shop.id,
      photos.flatMap((photo, i) => (i !== index ? [photo] : uri ? [toPhoto(uri)] : [])),
    );
    await this.db
      .update(restaurants)
      .set({ updatedAt: nowIso() })
      .where(eq(restaurants.id, shop.id));
    return true;
  }
}

function formPhotos(data: string | null): RestaurantPhoto[] {
  return data ? parsePhotos((JSON.parse(data) as { photos?: unknown }).photos) : [];
}
