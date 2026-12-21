# 課金（RevenueCat）の構成とセットアップ

判断の経緯は [ADR 0009](../adr/0009-billing-and-entitlement.md)、何を有料にするかは
[specs/pro-features.md](../specs/pro-features.md)。

## コードの構成

| ファイル | 役割 |
| --- | --- |
| `src/config/purchases.ts` | API キー（環境変数）・Pro の Entitlement ID（`pro`）・応援課金の商品 ID |
| `src/services/purchases/revenueCat.ts` | SDK（`react-native-purchases`）の薄いラッパ。画面とドメインは SDK を直接触らない |
| `src/services/purchases/entitlementSync.ts` | ストアの Pro 状態をローカルのキャッシュへ反映する純粋ロジック（テストあり） |
| `src/services/purchases/runtime.ts` | 起動・フォアグラウンド復帰・購入/復元のたびに同期するフック（`usePurchasesRuntime`）と「購入を復元」 |
| `src/app/support.tsx` | 応援課金の画面（設定 →「開発を応援する」） |

- 画面は従来どおり `user_settings.pro_entitlement`（`["settings"]` クエリ）だけを見て Pro を判定する。
  ストアに問い合わせられないとき（オフライン・障害）はキャッシュを書き換えず、最後に既知の値で動く。
- 匿名ローカルユーザーのまま使う。RevenueCat には appUserID を渡さず、SDK の匿名 ID に任せる。
- API キーが未設定のビルド（キーなしの開発ビルドや Web）は課金を無効化する。このとき設定画面に
  「Pro（テスト）」トグルが出て、Pro を手で切り替えて検証できる。キーがあるビルドではトグルの代わりに
  「購入を復元」が出る。

## セットアップ手順

1. **ストア側**
   - App Store Connect / Google Play Console で有料アプリ契約（口座・税務情報）を済ませる。
   - 消耗型（consumable）のアプリ内課金を 3 つ作る: `tip_small` / `tip_medium` / `tip_large`。
     価格はストア側で決める（画面はストアの価格表示をそのまま出す）。
   - Pro 用の非消耗型（non-consumable）の商品を作る（ペイウォール実装時に使う）。
2. **RevenueCat 側**
   - プロジェクトを作り、iOS / Android のアプリを登録してストアと接続する。
   - 上の商品を取り込み、Entitlement `pro` を作って **Pro の商品だけ**を紐づける
     （応援課金の商品はどの Entitlement にも紐づけない）。
   - 各アプリの「公開 SDK キー」を控える。
3. **アプリ側**
   - `.env.example` を `.env.local` にコピーし、`EXPO_PUBLIC_REVENUECAT_IOS_API_KEY` /
     `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` を入れる。EAS ビルドでは EAS の環境変数に同名で登録する。
   - 課金はネイティブモジュールを使うため、動作確認は開発ビルド（`npm run android` / `npm run ios`、
     または EAS の development ビルド）で行う。Expo Go では RevenueCat のプレビューモードになり、
     実際の購入はできない。
   - サンドボックスで購入を試す: iOS は Sandbox アカウント、Android はライセンステスターを登録する。

## 未実装

- Pro のペイウォール（購入画面）。今は統計などのロック表示から案内を出すだけで、キーのあるビルドでは
  「購入画面は準備中です」と表示する。
