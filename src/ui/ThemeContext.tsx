import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";

import { colors, getThemeMode, setThemeModeInternal, type ThemeMode } from "@/ui/theme";

/**
 * テーマモード(ライト/ダーク)の切替と永続化 (docs/specs/home-and-decision-ux.md #設定とその入口)。
 *
 * モジュールスコープのStyleSheet(themedStyles)を再解決するため、モード切替時は
 * key={mode} で画面ツリーごとremountする。ナビゲーション状態が初期化されるので、
 * 切替元の画面パスをreturnToで受け取りremount後に開き直す(設定画面からの切替用)。
 */

const THEME_MODE_KEY = "nomiico.theme_mode";

interface ThemeContextValue {
  mode: ThemeMode;
  /** モードを切り替えて永続化する。returnToはremount後に開き直す画面パス。 */
  setMode: (mode: ThemeMode, returnTo?: string) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: "light",
  setMode: () => {},
});

export function useThemeMode(): ThemeContextValue {
  return useContext(ThemeContext);
}

/** 起動時に保存済みモードを復元する。ThemeProviderのmountより前に呼ぶ(bootstrap内)。 */
export async function loadPersistedThemeMode(): Promise<void> {
  try {
    const stored = await SecureStore.getItemAsync(THEME_MODE_KEY);
    if (stored === "light" || stored === "dark") {
      setThemeModeInternal(stored);
    }
  } catch {
    // 復元失敗時はライトのまま起動する。
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(getThemeMode());
  const returnToRef = useRef<string | null>(null);

  const setMode = (next: ThemeMode, returnTo?: string) => {
    if (next === mode) {
      return;
    }
    setThemeModeInternal(next);
    returnToRef.current = returnTo ?? null;
    setModeState(next);
    SecureStore.setItemAsync(THEME_MODE_KEY, next).catch(() => {});
  };

  // remountでナビゲーションが初期化された後、切替元の画面を開き直す。
  useEffect(() => {
    const returnTo = returnToRef.current;
    if (!returnTo) {
      return;
    }
    returnToRef.current = null;
    const timer = setTimeout(() => router.push(returnTo as never), 0);
    return () => clearTimeout(timer);
  }, [mode]);

  return (
    <ThemeContext.Provider value={{ mode, setMode }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <View key={mode} style={{ flex: 1, backgroundColor: colors.background }}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}
