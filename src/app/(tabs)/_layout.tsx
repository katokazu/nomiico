import { Ionicons } from "@expo/vector-icons";
import { Link, Tabs } from "expo-router";
import { Pressable, type ColorValue } from "react-native";

import { colors } from "@/ui/theme";

/**
 * タブは ホーム/保存/探す/記録 の4つ (docs/adr/0007-search-tab.md)。
 * 設定はタブを増やさずホーム右上の歯車から入る。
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

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: colors.background },
        headerStyle: { backgroundColor: colors.background },
        headerTitleStyle: { fontWeight: "800", color: colors.ink },
        headerShadowVisible: false,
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
            <Link href="/settings" asChild>
              {/* 画面端に張り付かないよう右マージンを取る。 */}
              <Pressable hitSlop={12} style={{ marginRight: 16 }}>
                <Ionicons name="settings-outline" size={22} color={colors.sub} />
              </Pressable>
            </Link>
          ),
        }}
      />
      <Tabs.Screen
        name="saved"
        options={{ title: "保存", tabBarIcon: tabIcon("bookmark", "bookmark-outline") }}
      />
      <Tabs.Screen
        name="search"
        options={{ title: "探す", tabBarIcon: tabIcon("search", "search-outline") }}
      />
      <Tabs.Screen
        name="records"
        options={{ title: "記録", tabBarIcon: tabIcon("journal", "journal-outline") }}
      />
    </Tabs>
  );
}
