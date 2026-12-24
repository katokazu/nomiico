import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { localSqliteRepository } from "@/data/sqlite";
import { resolveListFields, type ListField } from "@/domain/listFields";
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

/** 一覧の行に出す項目。設定が変わらないかぎり同じ参照を返し、行の React.memo を効かせる。 */
export function useListFields(): ReadonlySet<ListField> {
  const saved = usePreferences()?.listFields;
  return useMemo(() => resolveListFields(saved), [saved]);
}
