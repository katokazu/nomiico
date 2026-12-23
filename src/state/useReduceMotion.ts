import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

import { usePreferences } from "@/state/usePreferences";

/** 動きを減らすか。OS の設定かアプリ内の設定のどちらかがオンなら減らす (docs/specs/choice-and-visit.md U10)。 */
export function useReduceMotion(): boolean {
  const preferred = usePreferences()?.reduceMotion ?? false;
  const [system, setSystem] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => active && setSystem(enabled))
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setSystem);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return preferred || system;
}
