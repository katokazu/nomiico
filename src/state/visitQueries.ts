import type { QueryClient } from "@tanstack/react-query";

/**
 * 訪問記録を変更したあとのクエリキャッシュ更新。
 *
 * 記録タブのタイムライン(`["visits","timeline",direction]`)はoffset方式の
 * ページングで読む。記録が増減するとページ境界がずれるため、単に無効化して
 * 各ページを同じoffsetで取り直すと、繰り上がった記録が表示から抜け落ちたり
 * 重複したりする。件数が変わりうる操作のあとは先頭から取り直す。
 *
 * 訪問記録を書き換える画面は、`["visits"]` を直接invalidateせずこれを使うこと。
 */
export function refreshVisitQueries(queryClient: QueryClient): void {
  queryClient.resetQueries({ queryKey: ["visits", "timeline"] });
  // 店舗詳細の訪問履歴など、タイムライン以外のvisitsクエリは通常の無効化でよい
  // (タイムラインは上でリセット済みなので二重取得しないよう除く)。
  queryClient.invalidateQueries({
    queryKey: ["visits"],
    predicate: (query) => query.queryKey[1] !== "timeline",
  });
  // スマートリストは訪問で中身が変わる。
  void queryClient.invalidateQueries({ queryKey: ["lists"] });
  // 決定履歴は「行った記録」の有無を出す。振り返りと年間振り返りも訪問から集計している。
  void queryClient.invalidateQueries({ queryKey: ["decisionHistory"] });
  void queryClient.invalidateQueries({ queryKey: ["stats"] });
  void queryClient.invalidateQueries({ queryKey: ["annualReview"] });
}
