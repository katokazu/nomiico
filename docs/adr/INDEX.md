# ADRインデックス

ADR（アーキテクチャ判断記録）は、繰り返し再検討すべきでない判断を記録します。

## 記録

- [0001-platform-expo-react-native.md](0001-platform-expo-react-native.md): Expo / React Native でモバイル実装
- [0002-local-first-with-sync-seam.md](0002-local-first-with-sync-seam.md): ローカル SQLite ファースト + 将来同期シーム
- [0003-anonymous-auth-upgrade.md](0003-anonymous-auth-upgrade.md): 匿名ローカルユーザー → 任意昇格
- [0004-metadata-extraction-strategy.md](0004-metadata-extraction-strategy.md): OGP + 連携元保存 + 手動補完（0010で一部置き換え）
- [0010-no-embedded-web-search-or-remote-metadata.md](0010-no-embedded-web-search-or-remote-metadata.md): 外部サイトの埋め込み検索と自動メタデータ取得を行わない
- [0005-decision-engine-scope.md](0005-decision-engine-scope.md): 決定エンジンの MVP スコープ（gacha / swipe / roulette + 単一端末回し決めの vote / ranking。2026-06-30 改訂）
- [0006-home-as-daily-pick.md](0006-home-as-daily-pick.md): ホームをスコアリング抽選の「今日の一店」にする
- [0007-search-tab.md](0007-search-tab.md): 「探す」タブを追加する（保存済み店舗の検索。0006の3タブ方針を一部改訂）
- [0008-view-history-tab.md](0008-view-history-tab.md): 閲覧履歴を独立タブにする（0007の4タブ方針を一部改訂）
- [0009-billing-and-entitlement.md](0009-billing-and-entitlement.md): 課金基盤（RevenueCat）とエンタイトルメント判定シーム
- [0011-lists-as-context.md](0011-lists-as-context.md): リストを「アプリ全体を切り替える文脈」にする（Pro）
- [0012-home-widget-android-first.md](0012-home-widget-android-first.md): ホーム画面ウィジェットは Android から react-native-android-widget で作る
- [0013-annual-review-dom-components.md](0013-annual-review-dom-components.md): 年間振り返りのストーリーズは Expo DOM コンポーネントと Web ライブラリで描く（不採用）
- [0014-drafts.md](0014-drafts.md) — 下書きと店舗の永続化を分ける
- [0015-local-ocr.md](0015-local-ocr.md) — 端末内の文字認識と候補抽出を分離する
- [0016-search-to-decision.md](0016-search-to-decision.md) — 検索結果をガチャへ渡す（0007 の一部変更）
- [0017-pinned-restaurants.md](0017-pinned-restaurants.md) — ピン留めを店舗ごとに保持する
- [follow-up/INDEX.md](follow-up/INDEX.md) — 後続58項目の判断（F-0001〜F-0004）

## テンプレート

新しい記録には [template.md](template.md) を使ってください。

## 命名

番号付きのファイル名を使ってください。

```text
0001-short-title.md
0002-short-title.md
```
