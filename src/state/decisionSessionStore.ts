import { create } from "zustand";

import type { CandidateFilter, DecisionMode, Restaurant } from "@/domain/models";

/**
 * 決定セッション中の一時UI状態 (docs/patterns/implementation-patterns.md #データ取得状態管理)。
 * 永続化はdecisionRepository側。ここではswipeキューの進行など画面をまたぐ一時状態のみ持つ。
 */

export interface SwipeHistoryEntry {
  restaurant: Restaurant;
  result: "kept" | "rejected";
}

interface DecisionSessionState {
  sessionId: string | null;
  mode: DecisionMode | null;
  filter: CandidateFilter;
  /** 未判定の提示キュー。先頭が現在のカード。 */
  queue: Restaurant[];
  /** 判定済み(スワイプ順)。Undoは末尾から1件戻す (docs/specs/decide-flow.md #モード2)。 */
  history: SwipeHistoryEntry[];
  start: (
    sessionId: string,
    mode: DecisionMode,
    filter: CandidateFilter,
    queue: Restaurant[],
  ) => void;
  /** キュー先頭のカードを判定して履歴へ移す。 */
  swipe: (result: "kept" | "rejected") => void;
  /** 直前の判定を取り消し、カードをキュー先頭へ戻す。 */
  undo: () => void;
  reset: () => void;
}

const initialState = {
  sessionId: null,
  mode: null,
  filter: {},
  queue: [],
  history: [],
} satisfies Omit<DecisionSessionState, "start" | "swipe" | "undo" | "reset">;

export const useDecisionSessionStore = create<DecisionSessionState>((set) => ({
  ...initialState,
  start: (sessionId, mode, filter, queue) =>
    set({ sessionId, mode, filter, queue, history: [] }),
  swipe: (result) =>
    set((state) => {
      const [current, ...rest] = state.queue;
      if (!current) {
        return state;
      }
      return { queue: rest, history: [...state.history, { restaurant: current, result }] };
    }),
  undo: () =>
    set((state) => {
      const last = state.history[state.history.length - 1];
      if (!last) {
        return state;
      }
      return {
        queue: [last.restaurant, ...state.queue],
        history: state.history.slice(0, -1),
      };
    }),
  reset: () => set(initialState),
}));
