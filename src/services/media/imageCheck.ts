import * as FileSystem from "expo-file-system/legacy";

import { resolveImagePath } from "@/data/sqlite/imagePath";

/** 写真のファイルが残っていて、画像として読めるか (docs/specs/follow-up/data-protection.md SAFE07)。 */
export type ImageState = "ok" | "missing" | "unreadable";

/** 先頭の数バイトで見分ける。すべての写真を開くと時間がかかるため、中身全体は確かめない。 */
export function looksLikeImage(head: string): boolean {
  const bytes = globalThis.atob(head);
  return (
    bytes.startsWith("\xff\xd8\xff") || // JPEG
    bytes.startsWith("\x89PNG") ||
    bytes.startsWith("GIF8") ||
    bytes.startsWith("BM") ||
    bytes.startsWith("II*\0") || // TIFF
    bytes.startsWith("MM\0*") ||
    (bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP") ||
    bytes.slice(4, 8) === "ftyp" // HEIC・AVIF
  );
}

export async function checkImage(path: string): Promise<ImageState> {
  const uri = resolveImagePath(path) ?? path;
  // 端末の外の画像(URL)は通信が要るので、ここでは欠けていると決めつけない。
  if (/^https?:/i.test(uri)) return "ok";
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) return "missing";
  if (info.size === 0) return "unreadable";
  try {
    const head = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: 12,
    });
    return looksLikeImage(head) ? "ok" : "unreadable";
  } catch {
    return "unreadable";
  }
}

const PARALLEL = 16;

/** 読めない写真だけを、理由と一緒に返す。 */
export async function findBrokenImages<T extends { path: string }>(
  references: T[],
): Promise<{ reference: T; state: Exclude<ImageState, "ok"> }[]> {
  const broken: { reference: T; state: Exclude<ImageState, "ok"> }[] = [];
  for (let i = 0; i < references.length; i += PARALLEL) {
    const batch = references.slice(i, i + PARALLEL);
    const states = await Promise.all(batch.map((reference) => checkImage(reference.path)));
    states.forEach((state, index) => {
      if (state !== "ok") broken.push({ reference: batch[index], state });
    });
  }
  return broken;
}
