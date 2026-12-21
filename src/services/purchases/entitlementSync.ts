/**
 * Pro 状態の同期ロジック (docs/adr/0009-billing-and-entitlement.md #エンタイトルメント判定)。
 * SDK に依存しない純粋な部分だけをここに置き、テストで固定する。
 *
 * - ストア(RevenueCat)で確認できたら、その値でローカルのキャッシュ(user_settings.pro_entitlement)を更新する。
 * - 確認できない(オフライン・障害・未設定)ときはキャッシュを書き換えず、最後に既知の値で動かす。
 */

/** customerInfo.entitlements.active のキー集合に Pro の Entitlement が含まれるか。 */
export function hasActiveEntitlement(
  activeEntitlements: Record<string, unknown>,
  entitlementId: string,
): boolean {
  return Object.prototype.hasOwnProperty.call(activeEntitlements, entitlementId);
}

export type ProSyncDeps = {
  /** ストアに問い合わせた Pro 状態。取得できなければ例外を投げる。 */
  fetchIsPro: () => Promise<boolean>;
  /** ローカルにキャッシュ済みの Pro 状態。 */
  readCached: () => Promise<boolean>;
  /** キャッシュを書き換える(確認日時も更新される)。 */
  writeCached: (isPro: boolean) => Promise<void>;
};

export type ProSyncResult = {
  isPro: boolean;
  /** ストアで確認できたか。false ならキャッシュの値で縮退している。 */
  verified: boolean;
  /** キャッシュの値が変わったか(画面の再取得が要るか)。 */
  changed: boolean;
};

/** ストアの値でキャッシュを更新する。取得に失敗したら最後に既知の値を返す。 */
export async function syncProEntitlement(deps: ProSyncDeps): Promise<ProSyncResult> {
  const cached = await deps.readCached();
  let fetched: boolean;
  try {
    fetched = await deps.fetchIsPro();
  } catch {
    return { isPro: cached, verified: false, changed: false };
  }
  await deps.writeCached(fetched);
  return { isPro: fetched, verified: true, changed: fetched !== cached };
}

/**
 * 現在の Offering から Pro の買い切りパッケージを選ぶ。RevenueCat で「Lifetime」型に
 * 置いたものを優先し、無ければ先頭のパッケージを使う。どちらも無ければ null。
 */
export function pickProPackage<P>(
  offering: { lifetime: P | null; availablePackages: P[] } | null | undefined,
): P | null {
  if (!offering) return null;
  return offering.lifetime ?? offering.availablePackages[0] ?? null;
}
