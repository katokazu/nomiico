import {
  requestWidgetUpdate,
  type WidgetRepresentation,
  type WidgetTaskHandler,
} from "react-native-android-widget";

import { DECISION_PREFILTER_LIMIT } from "@/config/scoring";
import { localSqliteRepository } from "@/data/sqlite";
import { bootstrapDatabase } from "@/data/sqlite/bootstrap";
import { buildTodayWidgetState, type TodayWidgetState } from "@/domain/todayWidget";

import { TODAY_WIDGET_NAME, TodayPickWidget } from "./TodayPickWidget";

/**
 * ホーム画面ウィジェット「今日の一店」の読み込み・描画・更新 (docs/specs/widget.md、ADR 0012)。
 * ウィジェットの描画はアプリと同じ JS で動くため、ホームと同じ Repository と抽選関数を使う。
 *
 * Android 専用。react-native-android-widget はネイティブモジュールが無い OS では読み込んだ時点で
 * 例外を投げるため、このファイルは index.js(Android のときだけ require)と
 * requestUpdate.android.ts からしか読み込まない。
 */

/** 端末内のデータから、ウィジェットに出す内容を作る。失敗してもアプリには影響させない。 */
export async function loadTodayWidgetState(now: Date = new Date()): Promise<TodayWidgetState> {
  try {
    // アプリを開かずにウィジェットだけが動く場合もあるため、データベースの準備から行う(冪等)。
    await bootstrapDatabase();
    const settings = await localSqliteRepository.settings.getSettings();
    if (!settings.proEntitlement) return buildTodayWidgetState({ isPro: false, pool: [], activeList: null, now });
    const [activeList, pool] = await Promise.all([
      localSqliteRepository.lists.getActiveList(),
      // ホームの「今日の一店」と同じ候補プール(いまのリストで絞り込み済み)。
      localSqliteRepository.restaurants.pickCandidates(
        {},
        { limit: DECISION_PREFILTER_LIMIT, orderBy: "decisionPrefilter" },
      ),
    ]);
    return buildTodayWidgetState({ isPro: true, pool, activeList, now });
  } catch (error) {
    console.warn("[widget] load failed", error);
    return { kind: "error" };
  }
}

async function renderTodayWidget(): Promise<WidgetRepresentation> {
  const state = await loadTodayWidgetState();
  return {
    light: <TodayPickWidget state={state} dark={false} />,
    dark: <TodayPickWidget state={state} dark />,
  };
}

/** ウィジェットの追加・定期更新・サイズ変更のたびに OS から呼ばれる(index.js で登録)。 */
export const widgetTaskHandler: WidgetTaskHandler = async ({
  widgetInfo,
  widgetAction,
  renderWidget,
}) => {
  if (widgetInfo.widgetName !== TODAY_WIDGET_NAME) return;
  switch (widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_UPDATE":
    case "WIDGET_RESIZED":
      renderWidget(await renderTodayWidget());
      break;
    default:
      // タップはアプリを開くだけ(OPEN_URI)なので、ここでは何もしない。
      break;
  }
};

/** 置かれているウィジェットを描き直す。置かれていなければ何もしない。 */
export function requestTodayWidgetUpdate(): void {
  requestWidgetUpdate({ widgetName: TODAY_WIDGET_NAME, renderWidget: renderTodayWidget }).catch(
    (error: unknown) => console.warn("[widget] update failed", error),
  );
}
