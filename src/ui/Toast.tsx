import { useEffect, useState } from "react";
import { AccessibilityInfo, Keyboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import { create } from "zustand";

import { useAppLockStore } from "@/services/lock/appLock";

/**
 * 画面をまたいで出る短い完了表示 (docs/specs/choice-and-visit.md U2)。
 * 保存して前の画面へ戻ったあとも「取り消す」を押せるよう、ルートに1つだけ置く。
 */
export interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastContent {
  id: number;
  message: string;
  actions: ToastAction[];
}

const useToastStore = create<{ toast: ToastContent | null }>(() => ({ toast: null }));
let nextId = 1;

export function showToast(message: string, actions: ToastAction[] = []): void {
  useToastStore.setState({ toast: { id: nextId++, message, actions } });
  AccessibilityInfo.announceForAccessibility(
    [message, ...actions.map((action) => `${action.label}ボタンがあります`)].join("。"),
  );
}

export function hideToast(): void {
  useToastStore.setState({ toast: null });
}

const PLAIN_MS = 3000;
const ACTION_MS = 7000;
/** 読み上げを使っているときは、ボタンまで移動する時間を取る。 */
const SCREEN_READER_MS = 20000;

export function ToastHost() {
  const toast = useToastStore((state) => state.toast);
  const locked = useAppLockStore((state) => state.locked);
  const insets = useSafeAreaInsets();
  const [screenReader, setScreenReader] = useState(false);
  const keyboardOpen = useKeyboardOpen();

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (mounted) setScreenReader(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setScreenReader);
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.actions.length === 0 ? PLAIN_MS : screenReader ? SCREEN_READER_MS : ACTION_MS;
    const timer = setTimeout(() => {
      if (useToastStore.getState().toast?.id === toast.id) hideToast();
    }, duration);
    return () => clearTimeout(timer);
  }, [toast, screenReader]);

  if (!toast || locked) return null;
  const content = (
    <View
      style={[
        styles.area,
        keyboardOpen
          ? { justifyContent: "flex-start", paddingTop: insets.top + 64 }
          : { paddingBottom: insets.bottom + 64 },
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.toast} accessibilityLiveRegion="polite">
        <Text style={styles.message} numberOfLines={6}>
          {toast.message}
        </Text>
        {toast.actions.map((action) => (
          <Pressable
            key={action.label}
            style={styles.actionTarget}
            accessibilityRole="button"
            onPress={() => {
              hideToast();
              action.onPress();
            }}
          >
            <Text style={styles.action}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  // iOS のモーダル画面はルートの上に別の階層で出るため、その上に重ねる。
  return Platform.OS === "ios" ? <FullWindowOverlay>{content}</FullWindowOverlay> : content;
}

/**
 * キーボードが開いているか。開いている間は、裏に隠れず入力欄にも重ならないヘッダーの下に出す
 * (続けて登録するときなど)。
 */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

// 暗い地に明るい文字で固定する(ライト・ダークのどちらでも背景から浮かせるため)。
const styles = StyleSheet.create({
  area: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "flex-end",
    paddingHorizontal: 16,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    backgroundColor: "#1F2937",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    paddingVertical: 6,
    paddingHorizontal: 16,
    elevation: 6,
  },
  message: { flex: 1, paddingVertical: 8, fontSize: 14, color: "#F9FAFB", lineHeight: 20 },
  actionTarget: { minHeight: 48, justifyContent: "center" },
  action: { fontSize: 14, fontWeight: "700", color: "#FFB49E" },
});
