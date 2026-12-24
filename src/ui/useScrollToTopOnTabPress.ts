import { useNavigation } from "expo-router";
import { useEffect, useRef } from "react";

import { useReduceMotion } from "@/state/useReduceMotion";

/**
 * 選択中のタブをもう一度押したら先頭へ戻す (docs/specs/follow-up/quality.md PERF08)。
 * 条件・並び順・選択は変えない。別のタブから来たときは、前の位置のまま見せる。
 */
export function useScrollToTopOnTabPress(scrollToTop: (animated: boolean) => void): void {
  const navigation = useNavigation();
  const reduceMotion = useReduceMotion();
  const run = useRef(() => {});
  useEffect(() => {
    run.current = () => scrollToTop(!reduceMotion);
  });
  useEffect(
    () =>
      // タブの中の画面だけが使うので、必ず tabPress を受け取れる。
      (navigation as { addListener(type: string, listener: () => void): () => void }).addListener(
        "tabPress",
        () => {
          if (navigation.isFocused()) run.current();
        },
      ),
    [navigation],
  );
}
