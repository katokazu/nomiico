import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";

import { confirmProAfterPurchase, syncProEntitlement, type ProSyncResult } from "./entitlementSync";
import {
  configurePurchases,
  fetchIsPro,
  onProChanged,
  purchasePro,
  restorePurchases,
  type ProOffer,
  type PurchaseOutcome,
} from "./revenueCat";

/**
 * 課金のアプリ側配線 (docs/adr/0009-billing-and-entitlement.md)。
 * 起動・フォアグラウンド復帰・購入/復元のたびにストアの Pro 状態をローカルのキャッシュへ反映する。
 * 画面は従来どおり user_settings.pro_entitlement(["settings"] クエリ)だけを見る。
 */

async function writeCachedPro(isPro: boolean): Promise<void> {
  await localSqliteRepository.settings.updateSettings({ proEntitlement: isPro });
}

/** ストアの Pro 状態をキャッシュへ反映する。失敗してもアプリ動作は止めない。 */
export async function refreshProEntitlement(queryClient: QueryClient): Promise<ProSyncResult> {
  const result = await syncProEntitlement({
    fetchIsPro,
    readCached: async () => (await localSqliteRepository.settings.getSettings()).proEntitlement,
    writeCached: writeCachedPro,
  });
  if (result.changed) {
    await queryClient.invalidateQueries({ queryKey: ["settings"] });
  }
  return result;
}

/** 設定画面の「購入を復元」。復元後の Pro 状態を返す。 */
export async function restoreAndSync(queryClient: QueryClient): Promise<boolean> {
  const isPro = await restorePurchases();
  await writeCachedPro(isPro);
  await queryClient.invalidateQueries({ queryKey: ["settings"] });
  return isPro;
}

/**
 * ペイウォールの購入ボタンの結果。
 * - granted: 購入でき、Pro も付与された
 * - not_granted: 支払いは成立したが Pro の付与を確認できない(RevenueCat の設定ミスや反映遅れ)
 * - cancelled: ユーザーが購入をやめた
 */
export type ProPurchaseResult = "granted" | "not_granted" | "cancelled";

/** ペイウォールの購入ボタン。購入の成立と Pro の付与を分けて確かめ、キャッシュへ反映する。 */
export async function purchaseProAndSync(
  queryClient: QueryClient,
  offer: ProOffer,
): Promise<ProPurchaseResult> {
  const { outcome, isPro }: { outcome: PurchaseOutcome; isPro: boolean } =
    await purchasePro(offer);
  if (outcome === "cancelled") return "cancelled";
  const granted = await confirmProAfterPurchase(isPro, fetchIsPro);
  // 付与を確認できたときだけ Pro にする。確認できないときはキャッシュを書き換えない
  // (起動・復帰時の同期か「購入を復元」で正しい状態に追いつかせる)。
  if (granted) {
    await writeCachedPro(true);
    await queryClient.invalidateQueries({ queryKey: ["settings"] });
  }
  return granted ? "granted" : "not_granted";
}

/** ルートレイアウトで DB 準備完了後に一度だけ有効化する。 */
export function usePurchasesRuntime(ready: boolean, queryClient: QueryClient): void {
  useEffect(() => {
    if (!ready || !configurePurchases()) return;

    const refresh = () => {
      refreshProEntitlement(queryClient).catch((error: unknown) => {
        console.warn("[purchases] refresh failed", error);
      });
    };
    refresh();

    const unsubscribe = onProChanged((isPro) => {
      writeCachedPro(isPro)
        .then(() => queryClient.invalidateQueries({ queryKey: ["settings"] }))
        .catch((error: unknown) => console.warn("[purchases] cache update failed", error));
    });
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [ready, queryClient]);
}
