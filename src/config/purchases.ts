/**
 * ストア内課金(RevenueCat)の設定値 (docs/adr/0009-billing-and-entitlement.md、
 * docs/specs/pro-features.md #応援課金)。
 *
 * API キーは RevenueCat の「公開 SDK キー」(アプリに同梱してよい種類) を環境変数で渡す。
 * 未設定のビルドでは課金を無効化し、Pro は設定画面の「Pro（テスト）」トグルで検証する。
 */

/** プラットフォーム別の RevenueCat 公開 SDK キー。空なら課金を無効化する。 */
export const REVENUECAT_API_KEYS = {
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ?? "",
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY ?? "",
} as const;

/** Pro 買い切りに紐づく RevenueCat の Entitlement 識別子。 */
export const PRO_ENTITLEMENT_ID = "pro";

/**
 * 応援課金の商品。ストア(App Store / Google Play)に消耗型で同じ ID を登録する。
 * どの Entitlement にも紐づけない(Pro 判定に影響させない)。価格はストア側の表示を使う。
 */
export const TIP_PRODUCTS = [
  { id: "tip_small", label: "コーヒー1杯ぶん", icon: "cafe-outline" },
  { id: "tip_medium", label: "ランチ1回ぶん", icon: "restaurant-outline" },
  { id: "tip_large", label: "ディナー1回ぶん", icon: "wine-outline" },
] as const;

export type TipProductId = (typeof TIP_PRODUCTS)[number]["id"];
