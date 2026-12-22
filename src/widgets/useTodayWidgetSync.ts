import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";

import { requestTodayWidgetUpdate } from "./requestUpdate";

const UPDATE_DEBOUNCE_MS = 1000;

/**
 * アプリ側で「今日の一店」が変わりうるときにウィジェットの更新を頼む (docs/specs/widget.md #更新タイミング)。
 * スキップ・決定・保存・リストの切り替え・購入などはすべて TanStack Query のミューテーションを通るので、
 * 成功したミューテーションをまとめて拾う(画面ごとに呼び忘れない)。起動時の Pro 状態の同期は
 * 設定クエリの取り直しで拾う。続けて起きても 1 回にまとめる。
 */
export function useTodayWidgetSync(ready: boolean, queryClient: QueryClient): void {
  useEffect(() => {
    if (!ready) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        requestTodayWidgetUpdate();
      }, UPDATE_DEBOUNCE_MS);
    };

    schedule();
    const unsubscribeMutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "success") schedule();
    });
    const unsubscribeQueries = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        event.query.queryKey[0] === "settings"
      ) {
        schedule();
      }
    });
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") schedule();
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribeMutations();
      unsubscribeQueries();
      appState.remove();
    };
  }, [ready, queryClient]);
}
