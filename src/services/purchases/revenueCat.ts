import { Platform } from "react-native";
import Purchases, {
  PRODUCT_CATEGORY,
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesPackage,
  type PurchasesStoreProduct,
} from "react-native-purchases";

import {
  PRO_ENTITLEMENT_ID,
  REVENUECAT_API_KEYS,
  TIP_PRODUCTS,
  type TipProductId,
} from "@/config/purchases";

import { hasActiveEntitlement, pickProPackage } from "./entitlementSync";

/**
 * RevenueCat SDK の薄いラッパ (docs/adr/0009-billing-and-entitlement.md)。
 * 画面・ドメインは SDK を直接触らず、ここと runtime.ts 経由で使う。
 * 匿名ローカルユーザーのまま使う(appUserID は渡さず RevenueCat の匿名 ID に任せる)。
 */

function apiKey(): string {
  if (Platform.OS === "ios") return REVENUECAT_API_KEYS.ios;
  if (Platform.OS === "android") return REVENUECAT_API_KEYS.android;
  return "";
}

/** このビルドで課金が使えるか(API キーが設定された iOS / Android)。 */
export function isPurchasesAvailable(): boolean {
  return apiKey().length > 0;
}

let configured = false;

/** SDK を一度だけ初期化する。課金が使えないビルドでは false。 */
export function configurePurchases(): boolean {
  if (!isPurchasesAvailable()) return false;
  if (!configured) {
    Purchases.configure({ apiKey: apiKey() });
    configured = true;
  }
  return true;
}

function isPro(info: CustomerInfo): boolean {
  return hasActiveEntitlement(info.entitlements.active, PRO_ENTITLEMENT_ID);
}

/** ストアに問い合わせた現在の Pro 状態。取得できなければ例外。 */
export async function fetchIsPro(): Promise<boolean> {
  if (!configurePurchases()) throw new Error("purchases unavailable");
  return isPro(await Purchases.getCustomerInfo());
}

/** 購入・復元などで Pro 状態が変わったときに呼ばれる。解除関数を返す。 */
export function onProChanged(listener: (isPro: boolean) => void): () => void {
  if (!configurePurchases()) return () => undefined;
  const handler = (info: CustomerInfo) => listener(isPro(info));
  Purchases.addCustomerInfoUpdateListener(handler);
  return () => {
    Purchases.removeCustomerInfoUpdateListener(handler);
  };
}

/** 購入の復元(ストアアカウント基準)。復元後の Pro 状態を返す。 */
export async function restorePurchases(): Promise<boolean> {
  if (!configurePurchases()) throw new Error("purchases unavailable");
  return isPro(await Purchases.restorePurchases());
}

export type TipProduct = {
  id: TipProductId;
  label: string;
  icon: (typeof TIP_PRODUCTS)[number]["icon"];
  /** ストアの通貨・地域に合わせた価格表示。 */
  priceString: string;
  price: number;
  storeProduct: PurchasesStoreProduct;
};

/** 応援課金の商品をストアから取得し、価格の安い順に返す。ストアに無いものは除く。 */
export async function getTipProducts(): Promise<TipProduct[]> {
  if (!configurePurchases()) return [];
  const ids = TIP_PRODUCTS.map((p) => p.id);
  const products = await Purchases.getProducts(ids, PRODUCT_CATEGORY.NON_SUBSCRIPTION);
  const byId = new Map(products.map((p) => [p.identifier, p]));
  return TIP_PRODUCTS.flatMap((tip) => {
    const product = byId.get(tip.id);
    if (!product) return [];
    return [
      {
        id: tip.id,
        label: tip.label,
        icon: tip.icon,
        priceString: product.priceString,
        price: product.price,
        storeProduct: product,
      },
    ];
  }).sort((a, b) => a.price - b.price);
}

/** 購入の結果。キャンセルはエラーにしない。 */
export type PurchaseOutcome = "purchased" | "cancelled";

function isCancelled(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { userCancelled?: boolean | null; code?: unknown };
  return e.userCancelled === true || e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;
}

/** 応援課金を購入する(消耗型。何度でも買える)。 */
export async function purchaseTip(product: TipProduct): Promise<PurchaseOutcome> {
  if (!configurePurchases()) throw new Error("purchases unavailable");
  try {
    await Purchases.purchaseStoreProduct(product.storeProduct);
    return "purchased";
  } catch (error) {
    if (isCancelled(error)) return "cancelled";
    throw error;
  }
}

export type ProOffer = {
  /** ストアの通貨・地域に合わせた価格表示。 */
  priceString: string;
  package: PurchasesPackage;
};

/**
 * Pro の買い切り商品を RevenueCat の現在の Offering から取得する。
 * 商品を差し替えるときはアプリを更新せず RevenueCat 側で Offering を変える。
 */
export async function getProOffer(): Promise<ProOffer | null> {
  if (!configurePurchases()) return null;
  const offerings = await Purchases.getOfferings();
  const pkg = pickProPackage(offerings.current);
  if (!pkg) return null;
  return { priceString: pkg.product.priceString, package: pkg };
}

/** Pro を購入する。成功時は購入後の Pro 状態(通常 true)を返す。 */
export async function purchasePro(
  offer: ProOffer,
): Promise<{ outcome: PurchaseOutcome; isPro: boolean }> {
  if (!configurePurchases()) throw new Error("purchases unavailable");
  try {
    const { customerInfo } = await Purchases.purchasePackage(offer.package);
    return { outcome: "purchased", isPro: isPro(customerInfo) };
  } catch (error) {
    if (isCancelled(error)) return { outcome: "cancelled", isPro: false };
    throw error;
  }
}
