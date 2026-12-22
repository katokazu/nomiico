// アプリのエントリ。expo-router の画面に加えて、Android のホーム画面ウィジェット
// (docs/specs/widget.md)の描画処理を登録する。ウィジェットはアプリを開いていなくても
// OS から呼ばれるため、画面とは別にここで登録しておく必要がある。
// react-native-android-widget は Android 以外では読み込んだ時点で例外を投げるため、
// Android のときだけ require する。
import "expo-router/entry";
import { Platform } from "react-native";

if (Platform.OS === "android") {
  const { registerWidgetTaskHandler } = require("react-native-android-widget");
  const { widgetTaskHandler } = require("./src/widgets/todayWidgetRuntime");
  registerWidgetTaskHandler(widgetTaskHandler);
}
