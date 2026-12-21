import * as FileSystem from "expo-file-system/legacy";

/**
 * 画像パスの保存形式 (docs/database/schema.md #画像パス)。
 *
 * アプリ領域の画像(documentDirectory/images/…)は DB に相対パス `images/<file>` で保存し、
 * 読み出し時に現在の documentDirectory を前に付ける。iOS は再インストールや機種変更の
 * 復元でアプリ領域の絶対パスが変わるため、絶対パスのままだと画像が表示できなくなる。
 * アプリ領域外の URI(リモート URL 等)はそのまま保存・返却する。
 */

const RELATIVE_PREFIX = "images/";

function currentBaseDir(): string | null {
  return FileSystem.documentDirectory ?? null;
}

/** DB へ書く値に変換する。アプリ領域の画像なら相対パスにする。 */
export function toStoredImagePath(
  uri: string | undefined,
  baseDir: string | null = currentBaseDir(),
): string | undefined {
  if (!uri) return uri;
  if (baseDir && uri.startsWith(baseDir + RELATIVE_PREFIX)) {
    return uri.slice(baseDir.length);
  }
  return uri;
}

/** DB の値を表示・読み込みに使える URI に変換する。 */
export function resolveImagePath(
  stored: string | undefined,
  baseDir: string | null = currentBaseDir(),
): string | undefined {
  if (!stored || !baseDir) return stored;
  return stored.startsWith(RELATIVE_PREFIX) ? baseDir + stored : stored;
}
