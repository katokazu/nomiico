import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState, type ReactNode } from "react";
import { AppState, BackHandler, Keyboard, Platform, StyleSheet, Text, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";

import { handleAppStateForLock, unlockApp, useAppLockStore } from "@/services/lock/appLock";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/**
 * アプリロックの境目 (docs/specs/follow-up/pins-and-personalization.md PLUS03)。
 * 最初の認証が済むまで中身を作らない。以降は、入力中の内容を失わないよう中身を残したまま覆う。
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const loaded = useAppLockStore((state) => state.loaded);
  const locked = useAppLockStore((state) => state.locked);
  const covered = useAppLockStore((state) => state.covered);
  const notice = useAppLockStore((state) => state.notice);
  const [opened, setOpened] = useState(false);
  if (loaded && !locked && !opened) setOpened(true);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => handleAppStateForLock(next));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!notice) return;
    showToast(notice);
    useAppLockStore.setState({ notice: undefined });
  }, [notice]);

  const hidden = locked || covered;
  const cover = locked ? <LockScreen /> : <View style={styles.cover} />;
  return (
    <View style={styles.root}>
      {opened && (
        <View
          style={[styles.root, hidden && styles.hidden]}
          pointerEvents={hidden ? "none" : "auto"}
          accessibilityElementsHidden={hidden}
          importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
        >
          {children}
        </View>
      )}
      {/* iOS のモーダル画面はルートより手前の階層に出るため、その上に重ねる。 */}
      {loaded &&
        hidden &&
        (Platform.OS === "ios" ? <FullWindowOverlay>{cover}</FullWindowOverlay> : cover)}
    </View>
  );
}

function LockScreen() {
  const authenticating = useAppLockStore((state) => state.authenticating);
  const failed = useAppLockStore((state) => state.failed);

  useEffect(() => {
    Keyboard.dismiss();
    // 離れるときにもロック画面は出る。認証は、前に戻ってから1度だけ求める。
    if (AppState.currentState === "active") void unlockApp();
    const appState = AppState.addEventListener("change", (next) => {
      const { locked, authenticating: busy } = useAppLockStore.getState();
      if (next === "active" && locked && !busy) void unlockApp();
    });
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => {
      appState.remove();
      back.remove();
    };
  }, []);

  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <Ionicons name="lock-closed" size={40} color={colors.primary} />
      <Text style={styles.title}>ロックしています</Text>
      <Text style={styles.body} accessibilityLiveRegion="polite">
        {failed ? "確認できませんでした。もう一度お試しください。" : "端末の本人確認で開きます。"}
      </Text>
      <Button
        label={authenticating ? "確認しています..." : "ロックを解除"}
        icon="lock-open-outline"
        onPress={() => void unlockApp()}
        disabled={authenticating}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { flex: 1 },
    hidden: { opacity: 0 },
    cover: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      padding: 32,
      backgroundColor: c.background,
    },
    title: { fontSize: 20, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, lineHeight: 21, color: c.sub, textAlign: "center" },
  }),
);
