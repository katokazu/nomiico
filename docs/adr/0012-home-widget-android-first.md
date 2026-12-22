# ADR 0012: ホーム画面ウィジェットは Android から、react-native-android-widget で作る

## 状況

採用（2026-12-23）

## 背景

Pro 機能として「ホーム画面ウィジェット（今日の一店）」を入れる（[specs/widget.md](../specs/widget.md)、
[specs/pro-features.md](../specs/pro-features.md)）。ウィジェットはアプリ本体とは別のネイティブの仕組みで描画されるため、
Expo（SDK 56）では追加のライブラリと開発ビルドの作り直しが要る。候補は次の 2 つ。

- **expo-widgets**（SDK 56 版 56.0.x）: Expo 公式。iOS のホーム画面ウィジェットと Live Activity が主対象で、
  Android は Jetpack Glance による実装が入り始めた段階（config plugin は `enableAndroid` で明示的に有効化する
  実験扱い）。
- **react-native-android-widget**（0.26 系、`expo >= 54` 対応の config plugin あり）: Android 専用。
  ウィジェットを React のコンポーネントで書き、更新時にアプリの JS をバックグラウンドで動かして描画する。
  継続的に保守されている。

開発・検証に使っている端末は Android。

## 決定

- **Android を先に出す。** 実装は `react-native-android-widget` を使う。
- ウィジェットの描画処理（task handler）はアプリと同じ JS で動くので、端末内の SQLite を
  Repository 経由で読み、ホームと同じ `pickTodaysOne` で抽選する。ホームとウィジェットの表示が食い違わない。
- アプリ側は、今日の一店が変わる操作のあとに `requestWidgetUpdate` を呼んで更新を頼む。
- iOS は `expo-widgets` が安定してから別途判断する（iOS のウィジェットは JS を動かせないため、
  アプリが共有領域に「今日の一店」を書き出す方式になる）。

## 結果

- Android では、抽選ロジックを 2 つ持たずに済む。
- ネイティブの依存が増えるため、開発ビルドの作り直しが必要（`npm run android`）。
- iOS は当面ウィジェットなし。Pro の特典説明はプラットフォームごとに出し分ける。
- 将来 `expo-widgets` の Android 対応が安定したら、iOS と同じライブラリに寄せるかを見直す。

## 検討した代替案

- **expo-widgets で iOS/Android を同時に作る**: ライブラリは 1 つで済むが、SDK 56 時点の Android は実験扱いで、
  検証端末（Android）で安定して動かせる見込みが立たない。不採用（将来の再検討対象）。
- **ネイティブ（Kotlin / Swift）でウィジェットを自作する**: 自由度は高いが、抽選ロジックをネイティブ側に
  二重実装することになり、ホームとの不一致が起きやすい。不採用。
