import { create } from "zustand";

import type { DrawSettings } from "@/domain/drawMethod";
import type { CandidateFilter } from "@/domain/models";

/**
 * 検索結果や決定結果から、対象の店を決めてガチャを開くための一時参照
 * (docs/adr/0016-search-to-decision.md、docs/specs/choice-and-visit.md G8)。
 *
 * 店の ID 群や検索語を画面遷移のパラメータに載せないため、端末のメモリだけに置く。
 * 画面には番号だけを渡す。再起動などで見つからないときは、全店に切り替えず元の画面へ案内する。
 */
export interface GachaRequest {
  source: "search" | "retry" | "shortcut";
  /** ショートカットの名前。 */
  title?: string;
  /** 開いたらすぐ抽選を始める。 */
  autoStart?: boolean;
  /** この集合の外からは引かない。undefined は元の母集団がないとき。 */
  restaurantIds?: string[];
  excludeIds?: string[];
  filter?: CandidateFilter;
  draw?: DrawSettings;
  /** 決め直しのとき、元の決定。代わりが決まったら差し替え済みにする。 */
  replacesSessionId?: string;
}

interface GachaRequestState {
  id: number;
  request: GachaRequest | null;
  put: (request: GachaRequest) => string;
}

export const useGachaRequestStore = create<GachaRequestState>((set, get) => ({
  id: 0,
  request: null,
  put: (request) => {
    const id = get().id + 1;
    set({ id, request });
    return String(id);
  },
}));

export function takeGachaRequest(id: string | undefined): GachaRequest | null {
  const state = useGachaRequestStore.getState();
  return id !== undefined && id === String(state.id) ? state.request : null;
}
