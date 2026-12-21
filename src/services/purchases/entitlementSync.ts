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

/** pickProPackage が見る、パッケージの最小限の形(RevenueCat の PurchasesPackage と互換)。 */
export type ProPackageLike = {
  packageType: string;
  product: { productCategory: string | null; productType: string };
};

/**
 * 現在の Offering から Pro の買い切りパッケージを選ぶ。
 * ペイウォールは「買い切り・毎月の支払いなし」と表示するため、RevenueCat で Lifetime 型に置かれ、
 * かつ商品がサブスクリプションでないものだけを採る。条件に合わなければ null を返し、
 * 購入ボタンを出さない(設定ミスで月額商品を買い切りとして売らないため。先頭の商品へは落とさない)。
 */
export function pickProPackage<P extends ProPackageLike>(
  offering: { lifetime: P | null } | null | undefined,
): P | null {
  const pkg = offering?.lifetime;
  if (!pkg || pkg.packageType !== "LIFETIME") return null;
  if (pkg.product.productCategory !== "NON_SUBSCRIPTION") return null;
  // Apple の非更新サブスクリプションやプリペイドも NON_SUBSCRIPTION 側に入りうるため、型でも弾く。
  const allowedTypes = ["NON_CONSUMABLE", "CONSUMABLE", "UNKNOWN"];
  if (!allowedTypes.includes(pkg.product.productType)) return null;
  return pkg;
}

/**
 * 購入後に Pro が実際に付与されたかを確かめる。購入結果の customerInfo に Pro が無くても、
 * 反映の遅れに備えて一度だけストアへ問い合わせ直す。購入の成立と権限の付与を区別し、
 * 「支払い済みなのに Pro になっていない」状態を成功として扱わないためのもの。
 */
export async function confirmProAfterPurchase(
  isProInPurchaseResult: boolean,
  refetchIsPro: () => Promise<boolean>,
): Promise<boolean> {
  if (isProInPurchaseResult) return true;
  try {
    return await refetchIsPro();
  } catch {
    return false;
  }
}
