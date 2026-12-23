# ADR 0013: 年間振り返りのストーリーズは Expo DOM コンポーネントと Web ライブラリで描く

## 状況

採用（2026-12-23）

## 背景

年間振り返り（[specs/annual-review.md](../specs/annual-review.md)）を、スクロール 1 枚の画面から
ストーリーズ形式の豪華な体験へ作り直す。グラフ（Apache ECharts）、年間活動カレンダー（Cal-Heatmap）、
アニメーション（Motion）、カルーセル（Embla Carousel）、数値アニメーション、達成演出（canvas-confetti）、
SNS 共有画像（Satori）、動画書き出しを使いたい。これらはいずれも DOM 前提の Web ライブラリで、
React Native の画面からは直接使えない。

公式ドキュメントで確認した事実（2026-12-23 時点）:

- **Expo DOM コンポーネント**（`'use dom'`）: SDK 56 以降は `@expo/dom-webview` が既定で、WebView ライブラリの追加は不要。
  Expo Router + Expo Web を使っていない場合は `@expo/metro-runtime` / `react-dom` / `react-native-web` を入れる。
  props はシリアライズ可能な値だけで、関数 props（トップレベルのみ・非同期）でネイティブの処理を呼べる。
  リリースビルドでは DOM バンドルを端末内（`file://`）から読み、既定で secure context になる。
  Hermes ではなく通常の JS エンジンで動くため、起動はネイティブより遅い。
- **ECharts**（6.x、Apache-2.0）: `echarts/core` + `use()` で必要な部品だけ読み込める。
- **Cal-Heatmap**（4.2.x、MIT）: d3 / dayjs / Observable Plot（Legend 用）などに依存する。`date.timezone` に IANA 名、
  `data.source` に配列を渡せる。公式ドキュメントは `wa0x6e.github.io/cal-heatmap-doc/` に移っていて、
  旧ドメインは無関係なサイトへ転送されているため参照しない。
- **Embla Carousel React**（8.6.x、MIT、React 19 対応）。
- **Motion**（`motion/react`、15.x、MIT）: `MotionConfig reducedMotion="user"` でモーション低減に従う。
- **react-countup**: 2026-12-22 にリポジトリがアーカイブされ、非推奨になった。README は NumberFlow
  （`@number-flow/react`、MIT）への移行を案内している。
- **canvas-confetti**（ISC）: `disableForReducedMotion` がある。
- **Satori**（0.67.x、MPL-2.0）: ブラウザと Web Worker で動く（WASM 同梱）。フォントは ArrayBuffer で渡す。
  CSS の一部しか対応しない。PNG にするには別途ラスタライズ（canvas か resvg-wasm）が要る。
- **Remotion**: 個人と 3 人以下の会社は無料ライセンスで使える。ただし MP4 の書き出しは Node と Chrome による
  レンダリングが前提で、端末内では完結しない。
- **WebCodecs の `VideoEncoder`**: secure context が必要。Chrome 系は 94 以降で使える。Safari / iOS Safari は
  16.4〜18.x が一部対応、26 以降は対応。WKWebView での可否は実機での確認が要る。
- **Mediabunny**（MPL-2.0）: WebCodecs で H.264（`avc`）にエンコードし、MP4 に mux できる。`canEncode` で事前に判定できる。

## 決定

- 年間振り返りのストーリーズ本体を **1 つの Expo DOM コンポーネント**にする（`src/ui/wrapped/WrappedStory.tsx`）。
  上記の Web ライブラリはこの中だけで使う。
- **集計はネイティブ側**で行い、純粋関数でスナップショット（シリアライズ可能な plain object）を作ってから props で渡す。
  DOM 側は描画だけを担当し、DB・課金・共有・画面遷移・触覚フィードバックは非同期の関数 props でネイティブに頼む。
- 年の区切りは**端末のタイムゾーン**とし、使った IANA 名をスナップショットに含める
  （`visits.visited_at` は UTC ISO8601 で、年の範囲はローカル時刻の 1/1 0:00 から翌年 1/1 0:00 の手前まで。既存の `getAnnualReviewSource` と同じ）。
  Cal-Heatmap には集計済みのローカル日付を渡すため、`date.timezone` は `UTC` に固定する（二重に変換すると日がずれる）。
- 数値アニメーションは非推奨になった react-countup ではなく **NumberFlow**（`@number-flow/react`）を使う。
- **外部への通信をしない。** DOM バンドルには CSP（`default-src 'self'`、`connect-src 'none'` 相当）を設定し、
  文字は端末の日本語フォントで描く
  （Satori はフォントのデータが必要なので、共有画像の DOM バンドルにだけ日本語のサブセット（Noto Serif JP、OFL-1.1、約 2MB）を埋め込む）。データの URL 取得機能（Cal-Heatmap の remote source など）は使わない。
- 動画は Remotion を使わず、**canvas に描画 → WebCodecs → Mediabunny で MP4** を端末内で作る。エンコードできない端末では
  画像の連番の共有に切り替える。生成は端末内のジョブキューで 1 件ずつ処理する（詳細は動画生成の仕様で決める）。
- ライブラリは必要な部品だけ読み込み、`prefers-reduced-motion` のときは演出を止めるか弱める。

## 結果

- Web ライブラリをほぼそのまま使えるため、豪華な演出を短い工数で作れる。
- 振り返り画面だけ WebView を使うことになり、初回表示はネイティブ画面より遅い。バンドルも数 MB 増える。
- DOM 側を単体の Web ページとして固定データで動かせるので、Playwright で一連の操作をテストしやすい。
- 依存（d3 など）が増えるので、バンドルサイズとライセンス（MPL-2.0 の Satori / Mediabunny は改変しなければ通常の利用で問題ない）を定期的に見直す。
- iOS の動画書き出しは WKWebView の WebCodecs 対応しだいで、使えない場合は画像の連番だけになる。

実装で分かった、Metro で動かすための決まり:

- Cal-Heatmap は、実行時に名前が決まる import（言語ファイル）を含み、そのままではビルドが止まる。`babel.config.js` で
  そこだけを無効にし、言語は名前（`"ja"`）ではなくオブジェクトで渡す（名前で渡すと CDN へ読みに行く）。
  `d3-transition` も自分では読み込まないため、こちらで読み込む。
- Cal-Heatmap の `ghDay` は年末年始の数日が表示から落ちるため、`day` を使う。
- ECharts が使う `tslib` は、Metro では読み込み時に落ちる。`metro.config.js` で参照先を変える。
- NumberFlow は Chrome 125 より前の WebView で桁の位置がずれるため、`useCanAnimate` で確かめ、使えなければ数字だけを出す。
- 共有画像は `react-native-view-shot` をやめ、Satori で SVG にして canvas で PNG にする（resvg-wasm は使わない）。
  フォントは `connect-src 'none'` では fetch で読めないため、base64 を `inline-import` で文字列として埋め込む。
- Metro と古い WebView の問題は検証ページ（esbuild と新しい Chrome）では再現しない。Web ライブラリを足したり更新したりしたら、
  `npx expo export` と実機で確かめる。

## 検討した代替案

- **ネイティブだけで作る**（Reanimated / react-native-svg / Skia の自作グラフ・カレンダー）: 動作は速いが、指定のライブラリを使えず、
  グラフ・カレンダー・画像生成を自作することになり工数が大きい。
- **画面全体を Web 化する**: このアプリはモバイル専用のため対象外。
- **Remotion で動画を作る**: ライセンス上は無料で使えるが、書き出しにサーバー（Node + Chrome）が必要になり、
  ローカルファースト（[0002](0002-local-first-with-sync-seam.md)）と個人情報を外に出さない方針に合わない。
- **ffmpeg-kit**: 保守が終了しているため採用しない。
- **react-countup**: 非推奨になったため NumberFlow に置き換える。
