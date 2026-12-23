# テスト戦略

## 現在の状況

テストフレームワークは決定済み（[tech-stack](../architecture/tech-stack.md)、Jest + jest-expo）。ひな型に`urlNormalize`/`decisionEngine`のユニットテストを配置済み。

## MVPで重視するテスト

- 最小限の必須データで店舗を保存できる
- 外部メタデータ取得なしで店舗を保存できる
- 保存済み店舗を一覧表示できる
- 候補をフィルタできる
- ガチャ決定を実行できる
- スワイプ決定を実行できる
- 店舗を訪問済みにできる
- 訪問評価を追加できる

## 将来のテスト種別

- スコアリングとフィルタリングのユニットテスト
- 永続化の結合テスト
- 主要ユーザーフローのE2Eテスト
- 主要な決定画面のビジュアルチェック
スタックは [tech-stack](../architecture/tech-stack.md)（Jest + React Native Testing Library、E2E は後続で Maestro）。

## レイヤー別方針

- **ドメイン純関数（最重要・最優先）**: `scoring` / `decisionEngine` / `urlNormalize` は I/O を持たないため網羅的に単体テスト。
- **Repository（結合）**: インメモリ or テスト用 SQLite に対して CRUD・重複判定・CASCADE を検証。
- **services**: URL 正規化、重複判定、手動登録、共有入力の分岐を検証。外部 URL の自動 fetch は行わないことを前提にする。
- **UI**: 主要決定画面（gacha 結果 / swipe）の表示と操作を RTL で検証。
- **年間振り返りのストーリーズとシェア画像**: ネイティブアプリは Playwright で動かせないため、DOM コンポーネントだけを固定データで表示する
  検証ページ（`e2e/harness`）を Playwright で操作する（`npm run test:e2e`。端末の Chrome を使う。別のブラウザは `PW_CHANNEL`）。
- **E2E（後続）**: コアフロー（保存→決定→記録）を Maestro。

## MVP で必ずカバーするケース

- 最小データで店舗を保存できる。
- URL のみでも保存が成立する（暫定名のまま）。
- 重複 URL が新規作成されず既存へ誘導される（[save-flow](../specs/save-flow.md)）。
- URL 正規化がトラッキングパラメータを除去する。
- 外部 URL を自動 fetch しない（[security](../standards/security.md)、[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- 保存一覧の取得・フィルタ（候補がゼロにならない確認含む）。
- gacha が候補母集合から有効な 1 件を返す。
- gacha の重み付き抽選がスコアに比例する（統計的に検証）。
- swipe の kept/rejected が正しく記録され、kept 集合が得られる。
- 店舗を訪問済みにすると visit_count / last_visited_at が更新される。
- 訪問評価（星）を追加・後追い編集できる。
- アーカイブ済みが決定候補から除外される。

## CSV インポート（MVP 直後）

- BOM 付き / 引用フィールド（カンマ・改行含む）を正しく解析する。
- Takeout 形式（Title/Note/URL）を正しくマッピングする。
- ファイル内重複・既存重複をスキップしカウントする。
- 壊れた行をスキップしても全体が失敗しない。
- `import_batch_id` で新規作成行のみ Undo 削除でき、既存重複は削除されない。

## スコアリングのテスト指針

- 各要素関数 `f_*` の境界値（保存直後/180日超、未提案/直近提案、未訪問/複数訪問）。
- 重み変更が順位に与える影響のスナップショット。
- 提案理由文が寄与上位要素から正しく生成される。

## 非機能

- 候補数が多い場合の `pickCandidates` / スコア計算のパフォーマンス（端末内同期処理の許容時間）。
