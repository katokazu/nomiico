import type { QueryClient } from "@tanstack/react-query";

/**
 * 店舗・下書き・ラベル・所属が変わったあとのキャッシュ更新。
 * 保存・検索・詳細・履歴・統計・提案の表示を食い違わせないため、個別に無効化せずこれを使う。
 * 訪問の件数が変わる操作では、別に refreshVisitQueries も呼ぶ。
 */
export function refreshRestaurantQueries(queryClient: QueryClient): void {
  for (const key of [
    "restaurants",
    "drafts",
    "lists",
    "tags",
    "genres",
    "areas",
    "viewHistory",
    "stats",
    "annualReview",
    "preferences",
  ]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}
