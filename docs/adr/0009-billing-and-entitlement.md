# ADR 0009: 課金基盤とエンタイトルメント判定

## Status

Accepted (2026-12-22 実装。構成とセットアップは [architecture/billing.md](../architecture/billing.md))

## Context

Pro 機能を導入する（[specs/pro-features.md](../specs/pro-features.md)）。実装に先立ち、次の 2 つを決める必要がある。

1. **課金基盤**: ストア内課金（App Store / Google Play）をどう実装するか。
2. **エンタイトルメント判定**: 「この owner が Pro か」をどこで判定し、どう永続化・キャッシュするか。

制約は既存方針から来る。

- ローカルファースト / オフライン動作（[ADR 0002](0002-local-first-with-sync-seam.md)）。課金判定がネットワーク必須だと、機内モードで Pro 機能が使えなくなり体験を損なう。
- 匿名ローカルユーザー（[ADR 0003](0003-anonymous-auth-upgrade.md)）。ログイン必須にしない。購入の復元はストアのアカウントに依存する。
- サーバーを持たない（[ADR 0002](0002-local-first-with-sync-seam.md)）。レシート検証用の自前バックエンドは避けたい。
- Expo / React Native（[ADR 0001](0001-platform-expo-react-native.md)）。Expo Go では動かず、開発ビルド（EAS Dev Client）が要る。
- Pro 第1弾は**買い切り 1 本**（[specs/pro-features.md](../specs/pro-features.md)）。

## Decision

### 課金基盤: RevenueCat（`react-native-purchases`）を採用する

- ストア内課金の抽象化・レシート検証・エンタイトルメント管理・購入復元・クロスプラットフォームを
  RevenueCat に委ねる。自前のレシート検証バックエンドを持たない方針（[ADR 0002](0002-local-first-with-sync-seam.md)）と合う。
- Expo は **config plugin + EAS 開発ビルド**で対応（Expo Go 不可）。
- Pro 第1弾は **非消費型（non-consumable）の買い切り**プロダクト 1 種。RevenueCat の
  **Entitlement**（例: `pro`）1 つに紐づける。将来のクラウド同期サブスクは別 Entitlement を足す。
- **応援課金**（[specs/pro-features.md](../specs/pro-features.md) #応援課金）は**消耗型（consumable）**
  プロダクトを金額違いで数種置き、どの Entitlement にも紐づけない（Pro 判定に影響させない）。
- 購入復元は RevenueCat の `restorePurchases()`（ストアアカウント基準）。匿名ローカルユーザーの
  ままでよく、ログイン必須にはしない。

### エンタイトルメント判定: `EntitlementService` シームを設け、判定結果をローカルにキャッシュする

Repository シーム（[ADR 0002](0002-local-first-with-sync-seam.md)）と同じ発想で、Pro 判定を 1 か所に閉じ込める。

- **`EntitlementService`**（`src/services/entitlement/` 想定）を唯一の判定窓口にする。UI/ドメインは
  RevenueCat SDK を直接触らず、このサービス経由で `isPro` と機能ゲートを問い合わせる。
  - 例: `useIsPro(): boolean`、`assertWithinLimit(kind, currentCount)` 等。
  - 機能キーは列挙で定義（`ProFeature` enum: `fullBackup` / `stats` / `annualReview` / `lists` /
    `widget` / `extendedIcons`）。
  - 当初案にあった `darkMode` / `csvExport` / `unlimitedHallOfFame` は
    [specs/pro-features.md](../specs/pro-features.md) の見直しで**無料に確定**したため列挙から外した
    （ダークモードは提供済み、軽量CSV書き出しは所有権の担保、殿堂入りは決定モードのフィルタ条件）。
  - 同じく当初あった `unlimitedTags` / `unlimitedGenres` / `unlimitedAreas`（ラベル作成数の上限解放）も
    2026-12-22 の見直しで**撤廃**し、ラベル作成数は無料で無制限にした（下記「作成数の上限は設けない」）。
- **オフライン耐性のためローカルにキャッシュ**する。最後に確認できた Pro 状態を `user_settings` に
  持たせる（`pro_entitlement` = 0/1、`pro_checked_at` = UTC）。起動時に RevenueCat の
  `customerInfo` を取得できたらキャッシュを更新し、取得できない（オフライン等）ときは
  **最後に既知の値**で判定する。判定がネットワークに同期依存しないようにする。
- **作成数の上限は設けない**: 店舗・URL・訪問記録・殿堂入り・タグ/ジャンル/エリアのいずれも
  無料で無制限。当初はラベル作成数に無料上限（`FREE_LIMITS` と作成時ゲート）を置いていたが、
  到達するのは最も熱心なユーザーだけで、整理の使い勝手を削ってまで取る課金ではないと判断して
  撤廃した（[specs/pro-features.md](../specs/pro-features.md)）。Pro は「機能まるごとの解放」に絞る。
- **データを人質にしない**（[specs/pro-features.md](../specs/pro-features.md)）: Pro 解約後も
  既存データの閲覧・使用・削除はゲートしない。Pro 専用機能（統計の詳細・フルバックアップ等）の入口だけをロックする。

## Consequences

- 自前のレシート検証・課金サーバーが不要になり、ローカルファースト/無料運用方針を維持できる。
- Expo Go での動作確認ができなくなる（開発ビルド前提）。CI/ローカル手順の更新が要る。
- RevenueCat への外部依存が増える（SDK 初期化に API キー、障害時の縮退が必要）。→ ローカル
  キャッシュ判定でオフライン/障害時も**最後に既知の Pro 状態**で動くよう縮退させる。
- 機能ゲートが `EntitlementService` に集約され、Pro/無料の線引き変更が 1 か所で済む。テストでは
  サービスをモックして Pro/非 Pro 双方を検証できる。
- `user_settings` にカラム追加（`pro_entitlement` / `pro_checked_at`）→ Drizzle マイグレーション。
- 機種変更・再インストール時の Pro 復元はストアアカウント依存（`restorePurchases`）。データ本体の
  移行は CSV or 将来のクラウド同期（[specs/pro-features.md](../specs/pro-features.md)）。

## Alternatives Considered

- **`expo-in-app-purchases` / `react-native-iap` を直接使う**: 依存は減るが、レシート検証・
  エンタイトルメント管理・クロスプラットフォーム差異・復元を自前で実装する必要があり、
  サーバーレス方針だと検証が弱くなる。個人開発の運用負荷が高い。RevenueCat を優先。
- **自前バックエンドでレシート検証**: 最も堅牢だがサーバー常設が必要で [ADR 0002](0002-local-first-with-sync-seam.md) に反する。将来サブスク導入時に再検討。
- **エンタイトルメントを毎回オンライン判定**: 実装は単純だが、オフラインで Pro 機能が落ちて体験を
  損なう。ローカルキャッシュ + 縮退を採用。
- **判定をローカル DB に閉じた自前フラグのみ（RevenueCat 不使用）**: オフラインは楽だが、
  購入・復元・不正防止をすべて自作することになり非現実的。
