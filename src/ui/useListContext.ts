import { useQuery } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";

/**
 * リスト(docs/specs/lists.md)の表示に要る状態をまとめて引く。
 * - activeList: いま選んでいるリスト。null = 「すべて」
 * - lists: リスト一覧(店舗数付き)
 * - isPro: 作成・編集・出し入れができるか。Pro でなくなっても既存リストへの切り替えは続けられる
 */
export function useListContext() {
  const listsQuery = useQuery({
    queryKey: ["lists", "withCounts"],
    queryFn: () => localSqliteRepository.lists.listListsWithCounts(),
  });
  const activeQuery = useQuery({
    queryKey: ["lists", "active"],
    queryFn: () => localSqliteRepository.lists.getActiveList(),
  });
  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  return {
    lists: listsQuery.data ?? [],
    activeList: activeQuery.data ?? null,
    isPro: settingsQuery.data?.proEntitlement ?? false,
    isLoading: listsQuery.isLoading || activeQuery.isLoading,
  };
}
