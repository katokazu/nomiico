import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { createContext, useContext, useState, type ReactNode } from "react";
import { View } from "react-native";

import { colors, getThemeMode, setThemeModeInternal, type ThemeMode } from "@/ui/theme";

/**
 * テーマモード(ライト/ダーク)の切替と永続化 (docs/specs/home-and-decision-ux.md #設定とその入口)。
 *
 * モジュールスコープのStyleSheet(themedStyles)を再解決するため、モード切替時は
 * key={mode} で画面ツリーごとremountする。expo-routerのナビゲーション状態(現在URL)は
 * ルートの外側で保持されるため、remountしても表示中の画面はそのまま保たれる
 * (再ナビゲーションは不要。以前pushしていたことで画面が積み重なる不具合があった)。
 */

const THEME_MODE_KEY = "nomiico.theme_mode";

interface ThemeContextValue {
  mode: ThemeMode;
  /** モードを切り替えて永続化する。表示反映はProviderのremountに委ねる。 */
  setMode: (mode: ThemeMode) => void;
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

  const setMode = (next: ThemeMode) => {
    if (next === mode) {
      return;
    }
    setThemeModeInternal(next);
    setModeState(next);
    SecureStore.setItemAsync(THEME_MODE_KEY, next).catch(() => {});
  };

  return (
    <ThemeContext.Provider value={{ mode, setMode }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <View key={mode} style={{ flex: 1, backgroundColor: colors.background }}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}
