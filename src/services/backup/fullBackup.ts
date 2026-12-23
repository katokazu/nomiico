import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import type { Draft, Restaurant, Visit } from "@/domain/models";
import { protectImage } from "@/services/media/imageProtection";
import { IMAGE_DIR } from "@/services/media/persistImage";

import {
  BUNDLE_APP,
  BUNDLE_TYPE,
  BUNDLE_VERSION,
  parseBundle,
  serializeBundle,
  type BackupBundle,
  type BundleDraft,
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

/** 店舗＋訪問＋下書きからフルバックアップのバンドルを構築する。 */
export async function buildBundle(
  restaurantList: Restaurant[],
  visitList: Visit[],
  draftList: Draft[] = [],
): Promise<BackupBundle> {
  const images: Record<string, string> = {};
  const missing = new Set<string>();
  const uriToId = new Map<string, string>();

  const bundleRestaurants: BundleRestaurant[] = [];
  for (const r of restaurantList) {
    const thumbnailImage = await embedLocalImage(r.thumbnailUrl, images, uriToId, missing);
    bundleRestaurants.push({
      ref: r.id,
      name: r.name,
      sourceUrl: r.sourceUrl,
      extraUrls: r.extraUrls ?? [],
      thumbnailImage,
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
      form: draft.form,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    });
  }

  return {
    app: BUNDLE_APP,
    type: BUNDLE_TYPE,
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    restaurants: bundleRestaurants,
    visits: bundleVisits,
    drafts: bundleDrafts,
    missingImages: missing.size,
    images,
  };
}

/**
 * フルバックアップを1ファイルに書き出し、共有シートを開く。
 * onGenerated はファイルを作れた時点で呼ぶ(共有シートを閉じるまで待たずに記録するため)。
 */
export async function exportFullBackup(
  restaurantList: Restaurant[],
  visitList: Visit[],
  draftList: Draft[] = [],
  onGenerated?: () => Promise<void>,
): Promise<{ uri: string; missingImages: number; sheetOpened: boolean }> {
  const bundle = await buildBundle(restaurantList, visitList, draftList);
  const json = serializeBundle(bundle);
  const stamp = new Date().toISOString().slice(0, 10);
  const uri = `${FileSystem.cacheDirectory}nomiico-backup-${stamp}.nomiico.json`;
  await FileSystem.writeAsStringAsync(uri, json, { encoding: FileSystem.EncodingType.UTF8 });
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

/**
 * バンドル内の画像を端末の永続領域へ展開し、image id → ローカルURI の解決関数を返す。
 * 復元(importFullBackup)へ渡す。
 */
export async function materializeImages(
  bundle: BackupBundle,
): Promise<(imageId: string) => string | undefined> {
  const map = new Map<string, string>();
  const ids = Object.keys(bundle.images);
  if (ids.length > 0) {
    try {
      await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
    } catch {
      // 既存なら無視。
    }
  }
  for (const id of ids) {
    try {
      const dest = `${IMAGE_DIR}${id}.jpg`;
      protectImage(dest);
      await FileSystem.writeAsStringAsync(dest, bundle.images[id], {
        encoding: FileSystem.EncodingType.Base64,
      });
      map.set(id, dest);
    } catch {
      // 1枚失敗しても全体は続行(その画像は欠落する)。
    }
  }
  return (imageId: string) => map.get(imageId);
}

/** ファイルの中身を読み、フルバックアップとしてパースする(違えば null)。 */
export function parseBackupBundle(text: string): BackupBundle | null {
  return parseBundle(text);
}
