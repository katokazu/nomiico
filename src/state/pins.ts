import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { create } from "zustand";

import { localSqliteRepository } from "@/data/sqlite";
import { NORMAL_PIN_ID, type PinType } from "@/domain/pins";
import { usePreferences } from "@/state/usePreferences";

export const pinTypesQuery = {
  queryKey: ["pinTypes"],
  queryFn: () => localSqliteRepository.pins.listTypes(),
};

export function usePinTypes(): PinType[] | undefined {
  return useQuery(pinTypesQuery).data;
}

/** 短押しで付け外しする種類。type が無ければ通常ピン。 */
export interface QuickPin {
  id: string;
  type?: PinType;
}

/** 最後に使った種類。その種類を消したあとは通常ピンに戻る (PIN02)。 */
export function useQuickPin(): QuickPin {
  const id = usePreferences()?.quickPinId;
  const type = usePinTypes()?.find((item) => item.id === id);
  return useMemo(() => (type ? { id: type.id, type } : { id: NORMAL_PIN_ID }), [type]);
}

interface PinSheetState {
  restaurantId: string | null;
  open: (restaurantId: string) => void;
  close: () => void;
}

/** 一覧・詳細のどこからでも同じピン選択を開くための状態。表示は PinSheet が1つだけ持つ。 */
export const usePinSheetStore = create<PinSheetState>((set) => ({
  restaurantId: null,
  open: (restaurantId) => set({ restaurantId }),
  close: () => set({ restaurantId: null }),
}));

export function refreshPinQueries(queryClient: QueryClient): void {
  for (const key of ["restaurants", "lists", "pinTypes", "pinExpiry", "viewHistory", "stats"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

/** これより先の期限は待たない(setTimeout の上限を避ける)。復帰や次の起動で読み直す。 */
const MAX_WAIT_MS = 24 * 60 * 60 * 1000;

/** 画面を開いたまま期限が来たら、一覧と件数を取り直す (PIN03・PIN04)。 */
export function usePinExpiryRefresh(ready: boolean, queryClient: QueryClient): void {
  const { data: next } = useQuery(
    {
      queryKey: ["pinExpiry"],
      queryFn: () => localSqliteRepository.pins.nextExpiry(),
      enabled: ready,
    },
    queryClient,
  );
  useEffect(() => {
    if (!next) return;
    const wait = Math.min(Math.max(0, Date.parse(next) - Date.now()), MAX_WAIT_MS);
    const timer = setTimeout(() => refreshPinQueries(queryClient), wait);
    return () => clearTimeout(timer);
  }, [next, queryClient]);
}
