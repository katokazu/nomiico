import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import type { Draft, Restaurant, Visit } from "@/domain/models";

import { toPhoto, type RestaurantPhoto } from "@/domain/photos";
import { toPinRecords } from "@/domain/pins";

import { requireFreeSpace } from "./freeSpace";
import {
  BUNDLE_APP,
  BUNDLE_TYPE,
  BUNDLE_VERSION,
  countBundle,
  serializeBundle,
  validateBundle,
  type BackupBundle,
  type BundleDraft,
  type BundlePhoto,
  type BundleRestaurant,
  type BundleVisit,
} from "./bundle";

/**
 * フルバックアップ(画像込みJSONバンドル)の書き出し/復元のネイティブ処理
 * (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * バンドルの構造・検証は bundle.ts の純関数に委ねる。
 */

function isRemote(uri: string | undefined): boolean {
  return !!uri && /^https?:\/\//i.test(uri);
}

/**
 * ローカル画像を base64 で埋め込み、その image id を返す(リモート/失敗時は undefined)。
 * 読めなかった画像は missing に控え、欠落を黙って成功扱いしない。
 */
async function embedLocalImage(
  uri: string | undefined,
  images: Record<string, string>,
  uriToId: Map<string, string>,
  missing: Set<string>,
): Promise<string | undefined> {
  if (!uri || isRemote(uri)) return undefined;
  const cached = uriToId.get(uri);
  if (cached) return cached;
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const id = Crypto.randomUUID();
    images[id] = base64;
    uriToId.set(uri, id);
    return id;
  } catch {
    missing.add(uri);
    return undefined;
  }
}

async function embedPhotos(
  photos: RestaurantPhoto[],
  images: Record<string, string>,
  uriToId: Map<string, string>,
  missing: Set<string>,
): Promise<BundlePhoto[]> {
  const embedded: BundlePhoto[] = [];
  for (const { uri, focusX, focusY } of photos) {
    const image = await embedLocalImage(uri, images, uriToId, missing);
    if (image) embedded.push({ image, focusX, focusY });
  }
  return embedded;
}

/** 店・訪問・下書き以外に書き出すもの。 */
export type BundleExtras = Pick<BackupBundle, "pinTypes" | "decisions" | "setup">;

/** 店舗＋訪問＋下書きからフルバックアップのバンドルを構築する。 */
export async function buildBundle(
  restaurantList: Restaurant[],
  visitList: Visit[],
  draftList: Draft[] = [],
  extras: BundleExtras = {},
): Promise<BackupBundle> {
  const images: Record<string, string> = {};
  const missing = new Set<string>();
  const uriToId = new Map<string, string>();

  const bundleRestaurants: BundleRestaurant[] = [];
  for (const r of restaurantList) {
    const photos = await embedPhotos(
      r.photos?.length ? r.photos : r.thumbnailUrl ? [toPhoto(r.thumbnailUrl)] : [],
      images,
      uriToId,
      missing,
    );
    bundleRestaurants.push({
      ref: r.id,
      name: r.name,
      sourceUrl: r.sourceUrl,
      extraUrls: r.extraUrls ?? [],
      thumbnailImage: photos[0]?.image,
      photos,
      nickname: r.nickname,
      emoji: r.emoji,
      urlLabels: r.urlLabels,
      genres: r.genres.map((g) => g.name),
      areas: r.areas.map((a) => a.name),
      lists: r.lists.map((l) => l.name),
      tags: r.tags.map((t) => t.name),
      address: r.address,
      nearestStation: r.nearestStation,
      priceRange: r.priceRange,
      memo: r.memo,
      phone: r.phone,
      businessStatus: r.businessStatus,
      pinnedAt: r.pinnedAt,
      pinRelease: r.pinRelease,
      pins: toPinRecords(r.pins),
      desireLevel: r.desireLevel,
      favorite: r.favorite,
      personalRating: r.personalRating,
      hallOfFame: r.hallOfFame,
      visited: r.visited,
      visitCount: r.visitCount,
      archived: r.archived,
      createdAt: r.createdAt,
      lastVisitedAt: r.lastVisitedAt,
    });
  }

  const bundleVisits: BundleVisit[] = [];
  for (const v of visitList) {
    const photoImage = await embedLocalImage(v.photoUri, images, uriToId, missing);
    bundleVisits.push({
      restaurantRef: v.restaurantId,
      visitedAt: v.visitedAt,
      rating: v.rating,
      memo: v.memo,
      companion: v.companion,
      revisit: v.revisit,
      decisionRef: v.decisionSessionId,
      photoImage,
      createdAt: v.createdAt,
    });
  }

  const bundleDrafts: BundleDraft[] = [];
  for (const draft of draftList) {
    bundleDrafts.push({
      ref: draft.id,
      memo: draft.memo,
      urls: draft.urls,
      sourceType: draft.sourceType,
      image: await embedLocalImage(draft.imageUri, images, uriToId, missing),
      listName: draft.listName,
      photos: draft.form?.photos
        ? await embedPhotos(draft.form.photos, images, uriToId, missing)
        : undefined,
      // 端末内のファイルの場所は書き出さない。写真は photos に入れてある。
      form: draft.form && { ...draft.form, photos: undefined },
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    });
  }

  const bundle: BackupBundle = {
    app: BUNDLE_APP,
    type: BUNDLE_TYPE,
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    restaurants: bundleRestaurants,
    visits: bundleVisits,
    drafts: bundleDrafts,
    ...extras,
    missingImages: missing.size,
    images,
  };
  return { ...bundle, counts: countBundle(bundle) };
}

/**
 * フルバックアップを1ファイルに書き出し、共有シートを開く。
 * onGenerated はファイルを作れた時点で呼ぶ(共有シートを閉じるまで待たずに記録するため)。
 */
export async function exportFullBackup(
  restaurantList: Restaurant[],
  visitList: Visit[],
  draftList: Draft[] = [],
  extras: BundleExtras = {},
  onGenerated?: () => Promise<void>,
): Promise<{ uri: string; missingImages: number; sheetOpened: boolean }> {
  const bundle = await buildBundle(restaurantList, visitList, draftList, extras);
  const json = serializeBundle(bundle);
  // 戻せないファイルを「書き出せた」と伝えないよう、復元と同じ検証を通してから渡す。
  const checked = validateBundle(json);
  if (!checked.ok || Object.values(checked.issues).some((count) => count > 0)) {
    throw new Error("backup verification failed");
  }
  await requireFreeSpace(json.length);
  const stamp = new Date().toISOString().slice(0, 10);
  const uri = `${FileSystem.cacheDirectory}nomiico-backup-${stamp}.nomiico.json`;
  await FileSystem.writeAsStringAsync(uri, json, { encoding: FileSystem.EncodingType.UTF8 });
  const written = await FileSystem.getInfoAsync(uri);
  // UTF-8 のバイト数は文字数を下回らない。小さければ途中で切れている。
  if (!written.exists || written.size < json.length) throw new Error("backup file is incomplete");
  await onGenerated?.();
  const sheetOpened = await Sharing.isAvailableAsync();
  if (sheetOpened) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/json",
      dialogTitle: "フルバックアップを書き出す",
    });
  }
  return { uri, missingImages: bundle.missingImages ?? 0, sheetOpened };
}
