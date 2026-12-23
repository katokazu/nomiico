import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

/**
 * 年間振り返りのシェア画像 (docs/specs/annual-review.md #シェア画像)。
 * PNG をキャッシュ領域へ書き出し、OS の共有シートに渡すだけ。
 * 写真ライブラリへの保存や外部への送信はしない。
 */
export async function shareAnnualReviewImage(pngBase64: string, year: number): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("sharing unavailable");
  const uri = `${FileSystem.cacheDirectory}nomiico-${year}.png`;
  await FileSystem.writeAsStringAsync(uri, pngBase64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  await Sharing.shareAsync(uri, {
    mimeType: "image/png",
    UTI: "public.png",
    dialogTitle: `${year}年の振り返りをシェア`,
  });
}
