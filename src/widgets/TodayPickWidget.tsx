import { FlexWidget, TextWidget, type ColorProp } from "react-native-android-widget";

import type { TodayWidgetState } from "@/domain/todayWidget";
import { darkColors, lightColors, type ThemeColors } from "@/ui/theme";

/** ウィジェットの名前。app.json の config plugin の widgets[].name と揃える。 */
export const TODAY_WIDGET_NAME = "TodayPick";

/** タップで開く先 (docs/specs/widget.md #タップ時の遷移)。 */
const OPEN_HOME_URI = "nomiico:///";
const OPEN_PRO_URI = "nomiico:///pro?reason=widget";

const DESIRE_MAX = 5;

/**
 * ホーム画面ウィジェット「今日の一店」(docs/specs/widget.md)。
 * react-native-android-widget のコンポーネントで描く(Android のみ)。配色はアプリの共通トークン。
 */
export function TodayPickWidget({ state, dark }: { state: TodayWidgetState; dark: boolean }) {
  const c = dark ? darkColors : lightColors;
  const color = (value: string) => value as ColorProp;
  const uri = state.kind === "locked" ? OPEN_PRO_URI : OPEN_HOME_URI;

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri }}
      accessibilityLabel={describe(state)}
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "column",
        // 見出しのすぐ下に店名を続ける。大きくしたときは下に余白が残る。
        justifyContent: "flex-start",
        flexGap: 8,
        padding: 14,
        borderRadius: 20,
        backgroundColor: color(c.background),
        borderWidth: 1,
        borderColor: color(state.kind === "picked" && state.hallOfFame ? c.goldBorder : c.border),
      }}
    >
      <Header c={c} listName={"listName" in state ? state.listName : undefined} />
      <Body state={state} c={c} />
    </FlexWidget>
  );
}

function Header({ c, listName }: { c: ThemeColors; listName?: string }) {
  return (
    <FlexWidget
      style={{
        width: "match_parent",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <TextWidget
        text="今日の一店"
        style={{ fontSize: 13, fontWeight: "800", color: c.primary as ColorProp }}
      />
      {listName ? (
        <TextWidget
          text={listName}
          maxLines={1}
          truncate="END"
          style={{
            fontSize: 11,
            fontWeight: "700",
            color: c.onPrimary as ColorProp,
            backgroundColor: c.primary as ColorProp,
            borderRadius: 999,
            paddingHorizontal: 8,
            paddingVertical: 2,
          }}
        />
      ) : null}
    </FlexWidget>
  );
}

function Body({ state, c }: { state: TodayWidgetState; c: ThemeColors }) {
  if (state.kind !== "picked") {
    return (
      <TextWidget
        text={describe(state)}
        maxLines={3}
        truncate="END"
        style={{ fontSize: 14, color: c.body as ColorProp, lineHeight: 20 }}
      />
    );
  }
  return (
    <FlexWidget style={{ width: "match_parent", flexDirection: "column", flexGap: 4 }}>
      <TextWidget
        text={state.hallOfFame ? `🏆 ${state.name}` : state.name}
        maxLines={2}
        truncate="END"
        style={{ fontSize: 20, fontWeight: "800", color: c.ink as ColorProp }}
      />
      {state.meta ? (
        <TextWidget
          text={state.meta}
          maxLines={1}
          truncate="END"
          style={{ fontSize: 12, color: c.sub as ColorProp }}
        />
      ) : null}
      <TextWidget
        text={`行きたい度 ${"●".repeat(state.desireLevel)}${"○".repeat(
          Math.max(0, DESIRE_MAX - state.desireLevel),
        )}`}
        style={{ fontSize: 12, color: c.walk as ColorProp }}
      />
    </FlexWidget>
  );
}

/** 店を選べなかったときの文言と、読み上げ用の説明。 */
function describe(state: TodayWidgetState): string {
  switch (state.kind) {
    case "picked":
      return `今日の一店: ${state.name}`;
    case "locked":
      return "Pro で今日の一店をホーム画面に";
    case "empty":
      return state.listName
        ? `「${state.listName}」にはまだ店がありません。アプリでお店を入れましょう`
        : "行きたいお店を保存すると、ここに今日の一店が出ます";
    case "exhausted":
      return "今日はここまで。また明日";
    case "error":
      return "アプリを開いて、今日の一店を確かめてください";
  }
}
