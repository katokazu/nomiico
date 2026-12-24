import type { ReactNode } from "react";
import { create } from "zustand";

import { localSqliteRepository } from "@/data/sqlite";

/**
 * 手渡し中かどうか (docs/specs/follow-up/pins-and-personalization.md PLUS04)。
 * 手渡し中はアプリ全体を覆い、許可した内容だけを覆いの上に出す(ui/HandoffGate.tsx)。
 * 通知・リンク・共有で裏の画面が変わっても、覆いを外すまで見えない。
 */
interface HandoffState {
  active: boolean;
  /** 覆いの上に出す内容。無ければ「持ち主に返す」画面だけを出す。 */
  content: ReactNode | null;
}

export const useHandoffStore = create<HandoffState>(() => ({ active: false, content: null }));

export function startHandoff(): void {
  useHandoffStore.setState({ active: true });
  // 手渡し中にアプリが終了しても、次に開いたとき個人の画面から始めない。
  void localSqliteRepository.settings.setPreference("handoffActive", true).catch(() => {});
}

/** 持ち主に戻ったことを確かめてから呼ぶ。 */
export function endHandoff(): void {
  useHandoffStore.setState({ active: false, content: null });
  void localSqliteRepository.settings.setPreference("handoffActive", undefined).catch(() => {});
}

/** 起動時に、前回が手渡し中のまま終わっていれば覆ったまま始める。 */
export async function resumeHandoff(): Promise<void> {
  const { handoffActive } = await localSqliteRepository.settings.getPreferences();
  if (handoffActive) useHandoffStore.setState({ active: true });
}
