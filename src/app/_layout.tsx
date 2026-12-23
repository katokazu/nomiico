import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { ShareIntentProvider, useShareIntentContext } from "expo-share-intent";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { ReducedMotionConfig, ReduceMotion } from "react-native-reanimated";

import { bootstrapDatabase } from "@/data/sqlite/bootstrap";
import { usePurchasesRuntime } from "@/services/purchases/runtime";
import { useResurfacingRuntime } from "@/services/notifications/runtime";
import { useReduceMotion } from "@/state/useReduceMotion";
import { NotificationPermissionSheet } from "@/ui/NotificationPermissionSheet";
import { loadPersistedThemeMode, ThemeProvider } from "@/ui/ThemeContext";
import { colors } from "@/ui/theme";
import { showToast, ToastHost } from "@/ui/Toast";
import { useTodayWidgetSync } from "@/widgets/useTodayWidgetSync";

const queryClient = new QueryClient();

/**
 * ルートレイアウト (docs/patterns/implementation-patterns.md #ルーティング)。
 * 永続データはTanStack Query経由でRepositoryを呼ぶ。
 * マイグレーション/owner初期化/システムタグシードが終わるまで画面を出さない。
 * ShareIntentProviderで共有シート受信を検知し、保存完了画面(save)へ誘導する
 * (docs/specs/save-flow.md #エントリポイント1)。
 * 準備完了後はリサーフェシング通知の再スケジュールと通知タップの遷移を担う
 * (docs/specs/resurfacing.md)。課金(RevenueCat)の Pro 状態の同期もここから始める
 * (docs/adr/0009-billing-and-entitlement.md)。
 */
export default function RootLayout() {
  return (
    // スワイプモードのフリック操作(react-native-gesture-handler)のためルートで必須。
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ShareIntentProvider>
        <RootLayoutNav />
      </ShareIntentProvider>
    </GestureHandlerRootView>
  );
}

function RootLayoutNav() {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const { hasShareIntent, error: shareError, resetShareIntent } = useShareIntentContext();
  useResurfacingRuntime(state === "ready", queryClient);
  usePurchasesRuntime(state === "ready", queryClient);
  useTodayWidgetSync(state === "ready", queryClient);

  useEffect(() => {
    Promise.all([bootstrapDatabase(), loadPersistedThemeMode()])
      .then(() => setState("ready"))
      .catch(() => setState("error"));
  }, []);

  useEffect(() => {
    if (state === "ready" && hasShareIntent) {
      router.push("/save");
    }
  }, [state, hasShareIntent]);

  // 共有元の画像を読めなかったとき（権限切れ・削除済みなど）。黙って何も起きない状態にしない。
  useEffect(() => {
    if (state !== "ready" || !shareError) return;
    showToast("共有された内容を読み取れませんでした。もう一度共有してください");
    resetShareIntent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, shareError]);

  if (state !== "ready") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text>{state === "error" ? "初期化に失敗しました" : "準備中..."}</Text>
      </View>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AppStack />
        <NotificationPermissionSheet />
        <ToastHost />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/**
 * Stack本体。screenOptionsのテーマ色をrender内で評価するため、
 * ThemeProviderのremount配下に置く独立コンポーネントにする。
 */
function AppStack() {
  const reduceMotion = useReduceMotion();
  return (
    <>
      {/* バッジ・スワイプ・画像の拡大など、Reanimated の動きをまとめて省く。 */}
      {reduceMotion && <ReducedMotionConfig mode={ReduceMotion.Always} />}
      <Stack
        screenOptions={{
          headerShown: false,
          animation: reduceMotion ? "fade" : "default",
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: "800", color: colors.ink },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="save"
          options={{ headerShown: true, title: "共有から保存", presentation: "modal" }}
        />
        <Stack.Screen
          name="draft-form"
          options={{ headerShown: true, title: "とりあえず保存", presentation: "modal" }}
        />
        <Stack.Screen name="drafts" options={{ headerShown: true, title: "あとで整理" }} />
        <Stack.Screen
          name="drafts-organize"
          options={{ headerShown: true, title: "まとめて整理" }}
        />
        <Stack.Screen
          name="append-to-restaurant"
          options={{ headerShown: true, title: "登録済みのお店に追加", presentation: "modal" }}
        />
        <Stack.Screen
          name="unorganized"
          options={{ headerShown: true, title: "未整理のお店" }}
        />
        <Stack.Screen
          name="archived"
          options={{ headerShown: true, title: "アーカイブしたお店" }}
        />
        <Stack.Screen
          name="merge-restaurant"
          options={{ headerShown: true, title: "ほかのお店とまとめる" }}
        />
        <Stack.Screen name="settings" options={{ headerShown: true, title: "設定" }} />
        <Stack.Screen name="app-info" options={{ headerShown: true, title: "アプリ情報" }} />
        <Stack.Screen name="contact" options={{ headerShown: true, title: "ご意見・ご要望" }} />
        <Stack.Screen name="support" options={{ headerShown: true, title: "開発を応援する" }} />
        <Stack.Screen
          name="pro"
          options={{ headerShown: true, title: "nomiico Pro", presentation: "modal" }}
        />
        <Stack.Screen name="organize" options={{ headerShown: true, title: "ラベルの整理" }} />
        <Stack.Screen name="lists" options={{ headerShown: true, title: "リストの整理" }} />
        <Stack.Screen name="stats" options={{ headerShown: true, title: "振り返り" }} />
        <Stack.Screen
          name="annual-review"
          options={{ headerShown: true, title: "年間振り返り" }}
        />
        <Stack.Screen
          name="data-io"
          options={{ headerShown: true, title: "取り込み・書き出し" }}
        />
        <Stack.Screen
          name="restaurant-form"
          options={{ headerShown: true, title: "お店を登録", presentation: "modal" }}
        />
        <Stack.Screen name="restaurant/[id]" options={{ headerShown: true, title: "店舗詳細" }} />
        <Stack.Screen
          name="restaurant-preview"
          options={{ headerShown: true, title: "店舗詳細", presentation: "modal" }}
        />
        <Stack.Screen
          name="visit-form"
          options={{ headerShown: true, title: "訪問記録", presentation: "modal" }}
        />
        <Stack.Screen
          name="restaurant-visits"
          options={{ headerShown: true, title: "訪問履歴" }}
        />
        <Stack.Screen name="decide/gacha" options={{ headerShown: true, title: "ガチャ" }} />
        <Stack.Screen name="decide/swipe" options={{ headerShown: true, title: "スワイプ" }} />
        <Stack.Screen name="decide/together" options={{ headerShown: true, title: "みんなで" }} />
        <Stack.Screen
          name="decide/alternatives"
          options={{ headerShown: true, title: "ほかの候補" }}
        />
        <Stack.Screen name="decide/result" options={{ headerShown: true, title: "決定" }} />
      </Stack>
    </>
  );
}
