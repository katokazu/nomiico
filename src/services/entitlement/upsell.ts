import { router } from "expo-router";

/**
 * Pro アップセルの導線 (docs/specs/pro-features.md #Pro)。
 * 作成数の上限は設けないため、機能まるごとが Pro 専用のときだけ使う。
 *
 * ペイウォールへは「理由のキー」だけを渡し、表示する文言はアプリ内のこの表から引く。
 * ルートのパラメータは外部のリンク(nomiico://pro?reason=...)からも渡せるため、
 * 任意の文章を購入画面に出さないようにする。
 */
export const PRO_UPSELL_REASONS = {
  stats_dormant:
    "「眠っている行きたい」は Pro の機能です。長く行けていない保存を掘り起こして、今日の一店に戻せます。",
  stats_monthly: "「訪問の推移」は Pro の機能です。月ごとに何回行けたかを振り返れます。",
  stats_trend: "「よく行く傾向」は Pro の機能です。よく行くジャンルとエリアの偏りが見えます。",
  stats_highlights:
    "「思い出ハイライト」は Pro の機能です。行ったお店の写真を、思い出として並べて見返せます。",
  annual_review:
    "年間振り返りの詳細は Pro の機能です。眠っていたのに行けたお店や一番通ったお店を見返し、画像にしてシェアできます。",
  lists:
    "リスト分けは Pro の機能です。「京都旅行」「会社近く」のようなリストを作り、切り替えるだけで今日の一店や決定モードの候補をその場所の店に絞れます。",
  widget:
    "ホーム画面ウィジェットは Pro の機能です。アプリを開かなくても、今日の一店がホーム画面に出ます。",
  full_backup:
    "フルバックアップは Pro の機能です。写真なしの「軽量CSV」は無料でお使いいただけます。",
} as const;

export type ProUpsellReason = keyof typeof PRO_UPSELL_REASONS;

/** ルートのパラメータから表示文言を引く。知らないキーや配列は無視して null。 */
export function resolveUpsellReason(param: unknown): string | null {
  if (typeof param !== "string") return null;
  return Object.prototype.hasOwnProperty.call(PRO_UPSELL_REASONS, param)
    ? PRO_UPSELL_REASONS[param as ProUpsellReason]
    : null;
}

/** Pro のペイウォールを開く。reason を渡すと、案内された理由を上部に添える。 */
export function showProUpsell(reason?: ProUpsellReason): void {
  router.push({ pathname: "/pro", params: reason ? { reason } : {} } as never);
}
