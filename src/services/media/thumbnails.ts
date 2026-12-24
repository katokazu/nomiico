import * as FileSystem from "expo-file-system/legacy";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

import { imageFileName } from "./imageProtection";
import { IMAGE_DIR } from "./persistImage";

/**
 * 一覧・候補に使う縮小画像 (docs/specs/follow-up/quality.md PERF02)。
 * 保存画像は一度作ると中身が変わらないので、ファイル名だけで対応づける。差し替えると名前が変わり、
 * 表示位置は描画のときに当てるため、作り直しは要らない。
 * OSがいつ消してもよいキャッシュに置き、バックアップには含めない。
 */
const DIR = `${FileSystem.cacheDirectory}thumbnails/`;
/** 縮小画像の短い辺(px)。写真を大きく見せるカード(幅約400dp・2〜3倍密度)でも粗くならない仮の値。 */
export const THUMBNAIL_SHORT_SIDE = 640;
const QUALITY = 0.8;

const ready = new Set<string>();
const failed = new Set<string>();
/** 後から頼まれたものほど、いま画面に出ている。 */
const queue: string[] = [];
let running = false;
let listed: Promise<void> | null = null;

const thumbnailUri = (name: string) => `${DIR}${name}.jpg`;

/** 作ってある縮小画像。無ければ undefined。 */
export function cachedThumbnail(uri: string | undefined): string | undefined {
  if (!uri?.startsWith(IMAGE_DIR)) return undefined;
  const name = imageFileName(uri);
  return ready.has(name) ? thumbnailUri(name) : undefined;
}

/** 無ければ、手の空いたときに1枚ずつ作る。 */
export function requestThumbnail(uri: string | undefined): void {
  if (!uri?.startsWith(IMAGE_DIR)) return;
  const name = imageFileName(uri);
  if (ready.has(name) || failed.has(name)) return;
  const waiting = queue.indexOf(name);
  if (waiting >= 0) queue.splice(waiting, 1);
  queue.push(name);
  void drain();
}

/** 読めなくなった縮小画像を忘れ、作り直せるようにする。 */
export function forgetThumbnail(uri: string | undefined): void {
  if (uri) ready.delete(imageFileName(uri));
}

export async function deleteThumbnail(imageName: string): Promise<void> {
  ready.delete(imageName);
  try {
    await FileSystem.deleteAsync(thumbnailUri(imageName), { idempotent: true });
  } catch {
    // キャッシュなので、残ってもOSがいずれ消す。
  }
}

/** 前回までに作った分を読む。最初の画面が出る前に終わっていれば、その分から使える。 */
export function loadThumbnailIndex(): Promise<void> {
  listed ??= FileSystem.readDirectoryAsync(DIR)
    .then((files) => files.forEach((file) => ready.add(file.replace(/\.jpg$/, ""))))
    .catch(() => {}); // まだフォルダが無い
  return listed;
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await loadThumbnailIndex();
    for (let name = queue.pop(); name; name = queue.pop()) {
      if (!ready.has(name)) await create(name);
    }
  } finally {
    running = false;
  }
}

async function create(name: string): Promise<void> {
  let temporary: string | undefined;
  try {
    const original = await ImageManipulator.manipulate(IMAGE_DIR + name).renderAsync();
    const { width, height } = original;
    const scale = Math.min(1, THUMBNAIL_SHORT_SIDE / Math.min(width, height));
    const context = ImageManipulator.manipulate(original);
    const image = await context.resize({ width: Math.round(width * scale) }).renderAsync();
    temporary = (await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY })).uri;
    original.release();
    image.release();
    context.release();
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true });
    // 途中まで書いたファイルを使わないよう、できあがってから名前を付ける。
    await FileSystem.moveAsync({ from: temporary, to: thumbnailUri(name) });
    ready.add(name);
  } catch {
    // この起動のあいだは保存画像をそのまま使う。次の起動でもう一度試す。
    failed.add(name);
    if (temporary) await FileSystem.deleteAsync(temporary, { idempotent: true }).catch(() => {});
  }
}
