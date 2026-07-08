import { Alert } from "react-native";

import { LimitReachedError, RESOURCE_LABELS } from "./limits";

/**
 * 作成上限に達したエラーを、ユーザー向けのアップセル文言に変換する
 * (docs/specs/pro-features.md #Pro)。上限以外のエラーには触れない。
 */

/** LimitReachedError なら Pro アップセルの Alert を出して true。それ以外は false。 */
export function handleLimitReached(error: unknown): boolean {
  if (!(error instanceof LimitReachedError)) {
    return false;
  }
  const label = RESOURCE_LABELS[error.resource];
  Alert.alert(
    `${label}は無料で${error.limit}件までです`,
    `Pro にすると${label}を無制限に作れます。（現在は設定画面の「Pro（テスト）」をオンにすると解放されます）`,
  );
  return true;
}
