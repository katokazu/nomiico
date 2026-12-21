import { Alert } from "react-native";

/**
 * Pro アップセルの導線 (docs/specs/pro-features.md #Pro)。
 * 作成数の上限は設けないため、機能まるごとが Pro 専用のときだけ使う。
 */

/** 課金基盤(RevenueCat)が未接続の現状、購入導線の代わりに案内する文言。 */
const TEST_TOGGLE_HINT = "（現在は設定画面の「Pro（テスト）」をオンにすると試せます）";

/** 機能まるごとが Pro 専用のときのアップセル。ロック表示のタップから呼ぶ。 */
export function showProUpsell(title: string, benefit: string): void {
  Alert.alert(title, `${benefit}${TEST_TOGGLE_HINT}`);
}
