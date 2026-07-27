import { Alert } from "react-native";

import { LimitReachedError, RESOURCE_LABELS } from "./limits";

/**
 * 作成上限に達したエラーを、ユーザー向けのアップセル文言に変換する
 * (docs/specs/pro-features.md #Pro)。上限以外のエラーには触れない。
 */

/** 課金基盤(RevenueCat)が未接続の現状、購入導線の代わりに案内する文言。 */
const TEST_TOGGLE_HINT = "（現在は設定画面の「Pro（テスト）」をオンにすると試せます）";

/**
 * 機能まるごとが Pro 専用のときのアップセル。作成上限に当たったとき
 * (handleLimitReached) とは別の導線で、ロック表示のタップから呼ぶ。
 */
export function showProUpsell(title: string, benefit: string): void {
  Alert.alert(title, `${benefit}${TEST_TOGGLE_HINT}`);
}

/** LimitReachedError なら Pro アップセルの Alert を出して true。それ以外は false。 */
export function handleLimitReached(error: unknown): boolean {
  if (!(error instanceof LimitReachedError)) {
    return false;
  }
  const label = RESOURCE_LABELS[error.resource];
  Alert.alert(
    `${label}は無料で${error.limit}件までです`,
    `Pro にすると${label}を無制限に作れます。${TEST_TOGGLE_HINT}`,
  );
  return true;
}
