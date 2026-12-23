# Tech Stack

決定根拠は [ADR 0001](../adr/0001-platform-expo-react-native.md) / [0002](../adr/0002-local-first-with-sync-seam.md)。バージョンは実装開始時点の最新安定版に合わせる。

## Core

| 領域 | 選定 | 理由 |
|---|---|---|
| 言語 | TypeScript (strict) | 型安全。ドメイン語彙をそのまま型に。 |
| フレームワーク | Expo (React Native) | iOS/Android 1 コードベース。Share Extension 対応。 |
| ルーティング | expo-router | ファイルベース。ディープリンク / 共有遷移に強い。 |
| DB | expo-sqlite | 端末ローカル永続化。 |
| ORM / マイグレーション | Drizzle ORM | 型安全。SQLite↔Postgres 移植で将来の Supabase 移行容易。 |
| サーバー状態 / キャッシュ | TanStack Query | ローカル非同期クエリのキャッシュ・無効化・楽観更新を統一。 |
| UI 状態 | Zustand | 決定セッション中の一時状態など軽量グローバル状態。 |
| 共有受け口 | expo-share-intent | OS 共有シートからの URL / テキスト受信。 |
| 通知 | expo-notifications | 端末ローカルスケジュール通知。 |
| 秘匿ストレージ | expo-secure-store | owner_id 等の保管。 |
| 年間振り返りの描画 | Expo DOM コンポーネント＋ECharts / Cal-Heatmap / Motion / Embla / NumberFlow / canvas-confetti | Web ライブラリはこの画面の中だけで使う（[ADR 0013](../adr/0013-annual-review-dom-components.md)）。 |
| 外部メタデータ解析 | なし | 外部サイトの HTML / OGP / メタタグ / 画像は自動取得しない（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。 |

## Tooling

| 領域 | 選定 |
|---|---|
| Lint / Format | ESLint + Prettier（Expo 既定の eslint-config-expo を基点） |
| テスト（単体/結合） | Jest + React Native Testing Library |
| シェア画像（年間振り返り） | Satori ＋ canvas（DOM コンポーネント内。フォントは同梱、通信なし） |
| テスト（年間振り返りの操作） | Playwright（`npm run test:e2e`。DOM コンポーネントだけを固定データで表示する） |
| テスト（E2E、後続） | Maestro（RN 向けで軽量） |
| ビルド / 配布 | EAS Build（Share Extension のため開発ビルド必須） |
| CI | GitHub Actions（lint → typecheck → test） |

## Not Used In MVP

- バックエンド / サーバー（[ADR 0002](../adr/0002-local-first-with-sync-seam.md)）
- Google Places / 地図 API（[ADR 0004](../adr/0004-metadata-extraction-strategy.md)）
- サーバー Push（FCM/APNs 経由）
- 認証プロバイダ（[ADR 0003](../adr/0003-anonymous-auth-upgrade.md)）

## Future (リモート導入時)

- Supabase（Postgres + Auth + Storage + Edge Functions + Realtime）
- Drizzle スキーマを Postgres ターゲットへ流用
- グループ決定（draft / vote）と端末間同期
