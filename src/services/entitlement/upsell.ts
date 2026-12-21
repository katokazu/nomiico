import { Alert } from "react-native";

import { isPurchasesAvailable } from "@/services/purchases/revenueCat";

/**
 * Pro アップセルの導線 (docs/specs/pro-features.md #Pro)。
 * 作成数の上限は設けないため、機能まるごとが Pro 専用のときだけ使う。
 */

/**
 * 購入画面(ペイウォール)が未実装の現状、購入導線の代わりに添える文言。
 * 課金未設定のビルドでは設定画面のテスト用トグルを案内する。
 */
function purchaseHint(): string {
  return isPurchasesAvailable()
    ? "（Pro の購入画面は準備中です）"
    : "（現在は設定画面の「Pro（テスト）」をオンにすると試せます）";
}

/** 機能まるごとが Pro 専用のときのアップセル。ロック表示のタップから呼ぶ。 */
export function showProUpsell(title: string, benefit: string): void {
  Alert.alert(title, `${benefit}${purchaseHint()}`);
}
