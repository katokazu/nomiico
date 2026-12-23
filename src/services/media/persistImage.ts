import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

import { protectImage } from "./imageProtection";
import { planImageWidth } from "./imageSize";

/**
 * 選んだ/撮った/共有された画像を端末の永続領域(documentDirectory)へコピーする。
 * 元の URI はキャッシュ領域のことがあり、OS のキャッシュ削除で消えうる。
 * 大きすぎる写真は向きと縦横比を保って縮小する (docs/specs/choice-and-visit.md U6)。
 */

export const IMAGE_DIR = `${FileSystem.documentDirectory}images/`;

/** 永続領域へコピーできなかった。元の一時ファイルはいずれ消えるので、成功扱いにしない。 */
export class ImagePersistError extends Error {
  constructor() {
    super("画像を保存できませんでした。");
    this.name = "ImagePersistError";
  }
}

const JPEG_QUALITY = 0.85;

function safeExt(uri: string): string {
  const raw = uri.split("?")[0].split(".").pop() ?? "";
  const ext = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ext.length > 0 && ext.length <= 5 ? ext : "jpg";
}

/** 画像を永続領域へコピーし、その URI を返す。元のファイルは変更しない。 */
export async function persistImage(uri: string): Promise<string> {
  if (uri.startsWith(IMAGE_DIR)) {
    protectImage(uri);
    return uri;
  }
  // 共有シート受信のファイルは "file://" の無い素のパスで来ることがある。
  const source = uri.startsWith("/") ? `file://${uri}` : uri;
  const name = `${IMAGE_DIR}${Crypto.randomUUID()}`;
  try {
    await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
    const resized = await resizeIfLarge(source);
    const dest = resized ? `${name}.jpg` : `${name}.${safeExt(source)}`;
    protectImage(dest);
    await FileSystem.copyAsync({ from: resized ?? source, to: dest });
    if (resized) await FileSystem.deleteAsync(resized, { idempotent: true }).catch(() => {});
    return dest;
  } catch {
    throw new ImagePersistError();
  }
}

/** 縮小が要らない・できない画像では null。その場合は元のファイルをそのままコピーする。 */
async function resizeIfLarge(source: string): Promise<string | null> {
  try {
    const original = await ImageManipulator.manipulate(source).renderAsync();
    const width = planImageWidth(original.width, original.height);
    if (width === null) return null;
    const resized = await ImageManipulator.manipulate(source).resize({ width }).renderAsync();
    return (await resized.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY })).uri;
  } catch {
    return null;
  }
}
