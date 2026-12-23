# ドキュメントインデックス

このディレクトリは、AI支援開発のための階層化されたドキュメント構造に従います。

このファイルを案内役として使ってください。現在のタスクに必要な文書だけを読んでください。

## タスク別に読むべき文書

### プロダクト、UX、機能計画

- [domain/product-overview.md](domain/product-overview.md)
- [specs/feature-plan.md](specs/feature-plan.md)（日常の使い勝手71項目の一覧。状況は [specs/implementation-progress.md](specs/implementation-progress.md)）
- [specs/drafts.md](specs/drafts.md)（店名なしで「とりあえず保存」「あとで整理」）
- [specs/restaurant-sharing.md](specs/restaurant-sharing.md)（LINE などへの候補共有）
- [specs/screenshot-ocr.md](specs/screenshot-ocr.md)（スクショからの店名・住所入力）
- [specs/pinned-restaurants.md](specs/pinned-restaurants.md)（店舗のピン留め・ピン留めした店だけの一覧）
- [specs/mvp.md](specs/mvp.md)
- [specs/user-flows.md](specs/user-flows.md)
- [specs/save-flow.md](specs/save-flow.md)
- [specs/decide-flow.md](specs/decide-flow.md)
- [specs/search-tab.md](specs/search-tab.md)
- [specs/scoring.md](specs/scoring.md)
- [specs/resurfacing.md](specs/resurfacing.md)
- [specs/csv-import.md](specs/csv-import.md)
- [../mockups/README.md](../mockups/README.md): 画面モック一覧（HTML）

### ドメインモデリング

- [domain/INDEX.md](domain/INDEX.md)
- [domain-models/INDEX.md](domain-models/INDEX.md)
- [domain-models/restaurant.md](domain-models/restaurant.md)
- [domain-models/decision-session.md](domain-models/decision-session.md)

### アーキテクチャまたは技術方針

- [architecture/INDEX.md](architecture/INDEX.md)
- [architecture/overview.md](architecture/overview.md)
- [architecture/tech-stack.md](architecture/tech-stack.md)
- [adr/INDEX.md](adr/INDEX.md)

### ローカル環境構築・ビルド

- [architecture/android-windows-build.md](architecture/android-windows-build.md): Windows での Android ローカルビルド

### データベース作業

- [database/INDEX.md](database/INDEX.md)
- [database/schema.md](database/schema.md)

### API作業

- [api/INDEX.md](api/INDEX.md)
- [api/api-design.md](api/api-design.md)

### 実装作業

- [patterns/INDEX.md](patterns/INDEX.md)
- [standards/coding.md](standards/coding.md)
- [testing/strategy.md](testing/strategy.md)

### セキュリティとプライバシー

- [standards/security.md](standards/security.md)

### ドキュメント作業

- [standards/documentation.md](standards/documentation.md)

## プロジェクト固有の信頼できる情報源

主要なプロダクトコンセプトは [domain/product-overview.md](domain/product-overview.md) にあります。

ドキュメント間で矛盾がある場合は、より具体的な文書を優先してください。それでも矛盾が残る場合は、変更と合わせて古い文書を更新してください。
