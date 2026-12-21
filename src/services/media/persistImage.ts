import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";

/**
 * 選んだ/撮った画像を端末の永続領域(documentDirectory)へコピーする。
 * expo-image-picker が返す URI はキャッシュ領域のことがあり、OS のキャッシュ削除で
 * 消えうる。永続化しておくことで表示の安定と将来の ZIP バックアップを両立する。
 */

export const IMAGE_DIR = `${FileSystem.documentDirectory}images/`;

function safeExt(uri: string): string {
  const raw = uri.split("?")[0].split(".").pop() ?? "";
  const ext = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ext.length > 0 && ext.length <= 5 ? ext : "jpg";
}

/**
 * 画像を永続領域へコピーし、その URI を返す。既に永続領域にある場合や
 * コピーに失敗した場合は元の URI をそのまま返す(呼出側は常に有効な URI を得る)。
 */
export async function persistImage(uri: string): Promise<string> {
  if (uri.startsWith(IMAGE_DIR)) return uri;
  // 共有シート受信のファイルは "file://" の無い素のパスで来ることがある。
  const source = uri.startsWith("/") ? `file://${uri}` : uri;
  try {
    await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
    const dest = `${IMAGE_DIR}${Crypto.randomUUID()}.${safeExt(uri)}`;
    await FileSystem.copyAsync({ from: source, to: dest });
    return dest;
  } catch {
    return uri;
  }
}
