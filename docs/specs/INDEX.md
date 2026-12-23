# 仕様インデックス

機能仕様とUXフローはここに置きます。

## 文書

- [mvp.md](mvp.md): 初期リリースのスコープ
- [user-flows.md](user-flows.md): 主要なユーザージャーニー
- [home-and-decision-ux.md](home-and-decision-ux.md): ホーム画面と決定UXの方針
- [save-flow.md](save-flow.md): 保存（共有/手動/URL/重複判定）
- [decide-flow.md](decide-flow.md): 決定モード（gacha/swipe/roulette）
- [search-tab.md](search-tab.md): 探すタブ（保存済み店舗の検索・履歴・お気に入り条件）
- [scoring.md](scoring.md): 「今行くべき」スコア式
- [resurfacing.md](resurfacing.md): 思い出す（ローカル通知）
- [csv-import.md](csv-import.md): CSV 一括取り込み（MVP 直後の初期拡張）
- [pro-features.md](pro-features.md): Pro機能の無料/有料の線引き
- [stats-dashboard.md](stats-dashboard.md): 振り返り・統計ダッシュボード（Pro）
- [annual-review.md](annual-review.md): 年間振り返り（Pro。シェア画像つき）
- [lists.md](lists.md): リスト分け＝アプリ全体を切り替える文脈（Pro、実装済み）
- [widget.md](widget.md): ホーム画面ウィジェット（今日の一店、Pro、Android のみ実装済み）

## 日常の使い勝手（D・S・O・A・B・C・G・V・U の71項目）

機能 ID の一覧は [機能計画](feature-plan.md)、実装と実機確認の状況は [implementation-progress.md](implementation-progress.md) を参照。

- [drafts.md](drafts.md) — とりあえず保存・あとで整理・正式登録・バックアップ
- [restaurant-sharing.md](restaurant-sharing.md) — LINE などへの店舗・候補のテキスト共有
- [screenshot-ocr.md](screenshot-ocr.md) — 端末内でのスクショ・写真の文字認識
- [save-and-browse.md](save-and-browse.md) — 保存・検索・店舗詳細の改善
- [choice-and-visit.md](choice-and-visit.md) — 抽選のやり直し・訪問記録・共通操作
- [pinned-restaurants.md](pinned-restaurants.md) — 店舗のピン留めと専用一覧

## 新しい仕様のテンプレート

新しい機能仕様には次の構成を使ってください。

```md
# 機能名

## 目的

## 対象外

## ユーザーストーリー

## UXフロー

## 機能要件

## データ要件

## エッジケース

## 未決事項
```
