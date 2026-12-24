import { Ionicons } from "@expo/vector-icons";
import { Link, Tabs } from "expo-router";
import { Pressable, View, type ColorValue } from "react-native";

import { ListSwitcherChip } from "@/ui/ListSwitcher";
import { colors } from "@/ui/theme";

/**
 * タブは ホーム/保存/探す/履歴/記録 の5つ。
 * 設定はホーム右上の歯車から入る。
 */

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

/** 選択中は塗り、非選択はアウトラインのIoniconsをタブアイコンにする。 */
function tabIcon(focusedName: IoniconName, outlineName: IoniconName) {
  return function TabIcon({ color, size, focused }: {
    color: ColorValue;
    size: number;
    focused: boolean;
  }) {
    return <Ionicons name={focused ? focusedName : outlineName} size={size} color={color} />;
  };
}

/** 保存・探すタブのヘッダー右。いまのリスト(docs/specs/lists.md)を常に見せる。 */
function listChipHeader() {
  return (
    <View style={{ marginRight: 16 }}>
      <ListSwitcherChip />
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: colors.background },
        headerStyle: { backgroundColor: colors.background },
        headerTitleStyle: { fontWeight: "800", color: colors.ink },
        headerShadowVisible: false,
        // 下のバーは高さが決まっているため、名前は拡大しない。アイコンと読み上げで分かるようにする。
        tabBarAllowFontScaling: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "ホーム",
          headerShown: true,
          tabBarIcon: tabIcon("home", "home-outline"),
          headerRight: () => (
            // 画面端に張り付かないよう右マージンを取る。リストのチップは設定の左に置く。
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginRight: 16 }}>
              <ListSwitcherChip />
              <Link href="/settings" asChild>
                <Pressable hitSlop={13} accessibilityRole="button" accessibilityLabel="設定">
                  <Ionicons name="settings-outline" size={22} color={colors.sub} />
                </Pressable>
              </Link>
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="saved"
        options={{
          title: "保存",
          tabBarIcon: tabIcon("bookmark", "bookmark-outline"),
          headerRight: listChipHeader,
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: "探す",
          tabBarIcon: tabIcon("search", "search-outline"),
          headerRight: listChipHeader,
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: "履歴",
          tabBarIcon: tabIcon("time", "time-outline"),
        }}
      />
      <Tabs.Screen
        name="records"
        options={{ title: "記録", tabBarIcon: tabIcon("journal", "journal-outline") }}
      />
    </Tabs>
  );
}
