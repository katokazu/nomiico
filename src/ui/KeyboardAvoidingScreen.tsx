import { useHeaderHeight } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, type StyleProp, type ViewStyle } from "react-native";

/**
 * 入力のある画面の外枠 (docs/specs/choice-and-visit.md U4)。開いたキーボードの分だけ下を詰め、
 * 入力中の欄と確定ボタンが裏に隠れないようにする。
 *
 * Android も画面全体に描画する設定では、キーボードを開いてもウィンドウが縮まないため、
 * iOS と同じ方法で避ける。ナビゲーションヘッダーは枠の外にあるので、その高さを差し引く。
 */
export function KeyboardAvoidingScreen({
  style,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const headerHeight = useHeaderHeight();
  return (
    <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={headerHeight}>
      {children}
    </KeyboardAvoidingView>
  );
}
