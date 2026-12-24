import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";


/** 日付が変わったら、日数や「今月」を条件にした一覧と件数を取り直す (PLUS01)。 */
export function useDayChangeRefresh(ready: boolean, queryClient: QueryClient): void {
  useEffect(() => {
    if (!ready) return;
    let day = new Date().toDateString();
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const now = new Date();
      const today = now.toDateString();
      if (today !== day) {
        day = today;
        void queryClient.invalidateQueries({ queryKey: ["restaurants"] });
        void queryClient.invalidateQueries({ queryKey: ["lists"] });
      }
      clearTimeout(timer);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(check, midnight.getTime() - now.getTime() + 1000);
    };
    check();
    // 裏に回っている間はタイマーが止まるので、戻ったときにも確かめる。
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [ready, queryClient]);
}
