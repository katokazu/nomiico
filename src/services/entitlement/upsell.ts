import { router } from "expo-router";

/**
 * Pro アップセルの導線 (docs/specs/pro-features.md #Pro)。
 * 作成数の上限は設けないため、機能まるごとが Pro 専用のときだけ使う。
 */

/**
 * Pro のペイウォールを開く。reason は「何をしようとして案内されたか」の一文で、
 * ペイウォールの上部に添える(例: 「振り返りの詳細は Pro の機能です」)。
 */
export function showProUpsell(reason?: string): void {
  router.push({ pathname: "/pro", params: reason ? { reason } : {} } as never);
}
