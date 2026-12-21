import * as Sharing from "expo-sharing";
import type { RefObject } from "react";
import type { View } from "react-native";
import { captureRef } from "react-native-view-shot";

/**
 * 年間振り返りのシェア画像 (docs/specs/annual-review.md #シェア画像)。
 * 画面内のカードを PNG にしてキャッシュ領域へ書き出し、OS の共有シートに渡すだけ。
 * 写真ライブラリへの保存や外部への送信はしない。
 */
export async function shareAnnualReviewImage(
  cardRef: RefObject<View | null>,
  year: number,
): Promise<void> {
  if (!cardRef.current) throw new Error("card is not mounted");
  const uri = await captureRef(cardRef, {
    format: "png",
    quality: 1,
    result: "tmpfile",
    fileName: `nomiico-${year}`,
  });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("sharing unavailable");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "image/png",
    UTI: "public.png",
    dialogTitle: `${year}年の振り返りをシェア`,
  });
}
