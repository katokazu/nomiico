# アーキテクチャインデックス

アーキテクチャ文書は、システムの技術的な形を説明します。

## 文書

- [overview.md](overview.md): システム構成・レイヤー
- [tech-stack.md](tech-stack.md): 技術選定
- [android-windows-build.md](android-windows-build.md): Windows での Android ローカルビルド手順・既知の問題
- [billing.md](billing.md): 課金（RevenueCat）の構成とストア・RevenueCat・API キーのセットアップ手順
- [data-backup.md](data-backup.md): OS バックアップ・機種変更でのデータ保全（Android バックアップ対象、画像パス、owner_id の引き継ぎ）

## 文書を追加するタイミング

次の要素を導入するときは、アーキテクチャ文書を追加してください。

- アプリケーションフレームワークの選定
- バックエンドまたはストレージの選定
- バックグラウンドジョブ
- 外部連携
- 認証
- 通知基盤

重要な判断は [../adr/INDEX.md](../adr/INDEX.md) に記録してください。
