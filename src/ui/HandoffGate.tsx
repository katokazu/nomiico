import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { BackHandler, Keyboard, Platform, StyleSheet, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { endHandoff, useHandoffStore } from "@/services/handoff";
import { HandoffReturn } from "@/ui/HandoffReturn";
import { themedStyles } from "@/ui/theme";
import { hideToast, showToast } from "@/ui/Toast";

/**
 * 手渡し中の覆い (docs/specs/follow-up/pins-and-personalization.md PLUS04)。
 * アプリロックと同じく中身を残したまま覆い、読み上げと操作の対象からも外す。
 */
export function HandoffGate({ children }: { children: ReactNode }) {
  const active = useHandoffStore((state) => state.active);
  const content = useHandoffStore((state) => state.content);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!active) return;
    hideToast();
    Keyboard.dismiss();
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      showToast("終わるときは「持ち主に返す」を押してください");
      return true;
    });
    return () => back.remove();
  }, [active]);

  const cover = (
    <View
      style={[styles.cover, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      accessibilityViewIsModal
    >
      {content ?? (
        <HandoffReturn
          title="スマホを持ち主に返してください"
          body="手渡し中に画面が変わったため、いったん隠しています。"
          onConfirmed={endHandoff}
        />
      )}
    </View>
  );
  return (
    <View style={styles.root}>
      <View
        style={[styles.root, active && styles.hidden]}
        pointerEvents={active ? "none" : "auto"}
        accessibilityElementsHidden={active}
        importantForAccessibility={active ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      {active && (Platform.OS === "ios" ? <FullWindowOverlay>{cover}</FullWindowOverlay> : cover)}
    </View>
  );
}

/** 手渡し中に見せる内容を、覆いの上に出す。許可した値だけを渡すこと。 */
export function HandoffContent({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    useHandoffStore.setState({ content: children });
  }, [children]);
  useLayoutEffect(() => () => useHandoffStore.setState({ content: null }), []);
  return null;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { flex: 1 },
    hidden: { opacity: 0 },
    cover: { ...StyleSheet.absoluteFill, backgroundColor: c.background },
  }),
);
