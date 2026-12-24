import { create } from "zustand";

import type { RestaurantSearchCriteria } from "@/domain/models";
import type { Shortcut } from "@/domain/shortcuts";

/**
 * 画面をまたいで渡す条件。検索した文字を画面遷移のパラメータに載せないため、端末のメモリだけに置く。
 * 受け取った画面が一度だけ使い、残さない。
 */
interface ConditionRequestState {
  /** 探すタブに入れる条件。 */
  search: RestaurantSearchCriteria | null;
  /** 作り始めるショートカットの中身。 */
  shortcut: Partial<Shortcut> | null;
}

export const useConditionRequestStore = create<ConditionRequestState>(() => ({
  search: null,
  shortcut: null,
}));

export function takeConditionRequest<K extends keyof ConditionRequestState>(
  key: K,
): ConditionRequestState[K] {
  const value = useConditionRequestStore.getState()[key];
  useConditionRequestStore.setState({ [key]: null });
  return value;
}
