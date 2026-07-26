/**
 * Pro課金の無料上限とゲート判定 (docs/specs/pro-features.md #無料上限値、
 * docs/adr/0009-billing-and-entitlement.md)。
 *
 * 判定は「新規作成時のみ」。既存データの閲覧・使用・削除はゲートしない
 * (データを人質にしない、docs/specs/pro-features.md)。上限値は運用データで見直す仮値。
 */

/**
 * 無料上限を持つリソース。殿堂入りは決定モード共通フィルタの条件そのもの
 * (＝決定品質の中核)なので上限を設けない (docs/specs/pro-features.md #無料のまま)。
 */
export type LimitedResource = "tags" | "genres" | "areas";

/**
 * 無料枠の作成数上限。Proは無制限。通常利用では当たらない値を狙うため、
 * エリア/ジャンルは実利用(東京圏で20は容易に到達)を踏まえて広めに取る。
 */
export const FREE_LIMITS: Record<LimitedResource, number> = {
  tags: 50,
  genres: 50,
  areas: 80,
};

/** アップセル文言用の日本語ラベル。 */
export const RESOURCE_LABELS: Record<LimitedResource, string> = {
  tags: "タグ",
  genres: "ジャンル",
  areas: "エリア",
};

/** 現在のPro状態を返す非同期プロバイダ。RevenueCat未接続の現状はローカル設定を読む。 */
export type ProProvider = () => Promise<boolean>;

/** 無料上限に達した作成をブロックしたことを表す型付きエラー。UI側でアップセルに変換する。 */
export class LimitReachedError extends Error {
  constructor(
    readonly resource: LimitedResource,
    readonly limit: number,
  ) {
    super(`limit reached: ${resource} (${limit})`);
    this.name = "LimitReachedError";
  }
}

/**
 * 作成前の上限チェック。Proなら常に通す。非Proで現在数が上限以上なら
 * LimitReachedError を投げる。currentCount はユーザー作成分(プリセット除く)の件数。
 */
export async function assertWithinLimit(
  resource: LimitedResource,
  currentCount: number,
  isPro: ProProvider,
): Promise<void> {
  if (await isPro()) return;
  const limit = FREE_LIMITS[resource];
  if (currentCount >= limit) {
    throw new LimitReachedError(resource, limit);
  }
}
