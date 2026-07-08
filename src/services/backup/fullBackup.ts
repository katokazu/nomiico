import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import type { Restaurant, Visit } from "@/domain/models";
import { IMAGE_DIR } from "@/services/media/persistImage";

import {
  BUNDLE_APP,
  BUNDLE_TYPE,
  BUNDLE_VERSION,
  parseBundle,
  serializeBundle,
  type BackupBundle,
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

/** ローカル画像を base64 で埋め込み、その image id を返す(リモート/失敗時は undefined)。 */
async function embedLocalImage(
  uri: string | undefined,
  images: Record<string, string>,
  uriToId: Map<string, string>,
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
    return undefined;
  }
}

/** 店舗＋訪問からフルバックアップのバンドルを構築する。 */
export async function buildBundle(
  restaurantList: Restaurant[],
  visitList: Visit[],
): Promise<BackupBundle> {
  const images: Record<string, string> = {};
  const uriToId = new Map<string, string>();

  const bundleRestaurants: BundleRestaurant[] = [];
  for (const r of restaurantList) {
    const thumbnailImage = await embedLocalImage(r.thumbnailUrl, images, uriToId);
    bundleRestaurants.push({
      ref: r.id,
      name: r.name,
      sourceUrl: r.sourceUrl,
      extraUrls: r.extraUrls ?? [],
      thumbnailUrl: isRemote(r.thumbnailUrl) ? r.thumbnailUrl : undefined,
      thumbnailImage,
      genres: r.genres.map((g) => g.name),
      areas: r.areas.map((a) => a.name),
      tags: r.tags.map((t) => t.name),
      address: r.address,
      nearestStation: r.nearestStation,
      priceRange: r.priceRange,
      memo: r.memo,
      desireLevel: r.desireLevel,
      favoriteLevel: r.favoriteLevel,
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
    const photoImage = await embedLocalImage(v.photoUri, images, uriToId);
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

  return {
    app: BUNDLE_APP,
    type: BUNDLE_TYPE,
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    restaurants: bundleRestaurants,
    visits: bundleVisits,
    images,
  };
}

/** フルバックアップを1ファイルに書き出し、共有シートを開く。 */
export async function exportFullBackup(
  restaurantList: Restaurant[],
  visitList: Visit[],
): Promise<{ uri: string }> {
  const bundle = await buildBundle(restaurantList, visitList);
  const json = serializeBundle(bundle);
  const stamp = new Date().toISOString().slice(0, 10);
  const uri = `${FileSystem.cacheDirectory}nomiico-backup-${stamp}.nomiico.json`;
  await FileSystem.writeAsStringAsync(uri, json, { encoding: FileSystem.EncodingType.UTF8 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/json",
      dialogTitle: "フルバックアップを書き出す",
    });
  }
  return { uri };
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
