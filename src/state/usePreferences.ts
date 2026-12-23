import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { localSqliteRepository } from "@/data/sqlite";
import type { AppPreferences } from "@/domain/models";

/** 端末内の表示設定(並び順・表示形式など)。読み込み中は undefined。 */
export function usePreferences(): AppPreferences | undefined {
  return useQuery({
    queryKey: ["preferences"],
    queryFn: () => localSqliteRepository.settings.getPreferences(),
  }).data;
}

/** 表示を先に切り替えてから保存する。保存に失敗しても、その場の表示は使い続けられる。 */
export function useSetPreference() {
  const queryClient = useQueryClient();
  return useCallback(
    <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => {
      queryClient.setQueryData<AppPreferences>(["preferences"], (current) => ({
        ...current,
        [key]: value,
      }));
      return localSqliteRepository.settings.setPreference(key, value).catch(() => {});
    },
    [queryClient],
  );
}
