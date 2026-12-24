import * as FileSystem from "expo-file-system/legacy";

import { imageFileName, protectedImageNames } from "./imageProtection";
import { IMAGE_DIR } from "./persistImage";
import { deleteThumbnail } from "./thumbnails";

/** 不要画像の整理 (docs/specs/choice-and-visit.md U7)。どこからも参照されない古い画像だけを消す。 */

export interface StoredImage {
  name: string;
  size: number;
  /** 更新日時(ミリ秒)。取れなければ undefined。 */
  modifiedAt?: number;
}

/** 保存の途中かもしれない新しいファイルは触らない。 */
const MIN_AGE_MS = 24 * 60 * 60 * 1000;
/** このアプリが付ける名前(UUID.拡張子)だけを対象にし、知らないファイルは残す。 */
const MANAGED_NAME = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]{1,5}$/i;

export function selectUnusedImages(
  files: StoredImage[],
  referencedUris: string[],
  protectedNames: ReadonlySet<string>,
  now: number,
): StoredImage[] {
  const referenced = new Set(referencedUris.map(imageFileName));
  return files.filter(
    ({ name, modifiedAt }) =>
      MANAGED_NAME.test(name) &&
      !referenced.has(name) &&
      !protectedNames.has(name) &&
      modifiedAt !== undefined &&
      now - modifiedAt >= MIN_AGE_MS,
  );
}

type LoadReferences = () => Promise<string[]>;

export async function findUnusedImages(loadReferences: LoadReferences): Promise<StoredImage[]> {
  const files = await listStoredImages();
  return selectUnusedImages(files, await loadReferences(), protectedImageNames(), Date.now());
}

/**
 * 確認した画像を消す。確認中に使われ始めたものは残すよう、参照を取り直してから消す。
 * 参照を読めなければ例外になり、1枚も消さない。
 */
export async function deleteUnusedImages(
  confirmed: StoredImage[],
  loadReferences: LoadReferences,
): Promise<{ count: number; size: number }> {
  const targets = selectUnusedImages(
    confirmed,
    await loadReferences(),
    protectedImageNames(),
    Date.now(),
  );
  let [count, size] = [0, 0];
  for (const image of targets) {
    try {
      await FileSystem.deleteAsync(IMAGE_DIR + image.name, { idempotent: true });
      await deleteThumbnail(image.name);
      count += 1;
      size += image.size;
    } catch {
      // 消せなかった1枚は残し、次回の整理に任せる。
    }
  }
  return { count, size };
}

export async function listStoredImages(): Promise<StoredImage[]> {
  const directory = await FileSystem.getInfoAsync(IMAGE_DIR);
  if (!directory.exists) return [];
  const images: StoredImage[] = [];
  for (const name of await FileSystem.readDirectoryAsync(IMAGE_DIR)) {
    const info = await FileSystem.getInfoAsync(IMAGE_DIR + name);
    if (!info.exists || info.isDirectory) continue;
    images.push({
      name,
      size: info.size,
      modifiedAt: info.modificationTime ? info.modificationTime * 1000 : undefined,
    });
  }
  return images;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}
