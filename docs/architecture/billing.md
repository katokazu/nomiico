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
| `src/app/pro.tsx` | Pro のペイウォール（購入・購入の復元）。統計/フルバックアップのロック表示と設定「nomiico Pro」から開く |
| `src/services/entitlement/upsell.ts` | `showProUpsell(reason)`。ロック表示からペイウォールへ遷移し、案内された理由を上部に添える。理由は決まったキー（`PRO_UPSELL_REASONS`）だけを渡し、文言はアプリ内で引く（外部リンクの任意文を購入画面に出さないため） |
| `src/app/support.tsx` | 応援課金の画面（設定 →「開発を応援する」） |

- 画面は従来どおり `user_settings.pro_entitlement`（`["settings"]` クエリ）だけを見て Pro を判定する。
  ストアに問い合わせられないとき（オフライン・障害）はキャッシュを書き換えず、最後に既知の値で動く。
- 匿名ローカルユーザーのまま使う。RevenueCat には appUserID を渡さず、SDK の匿名 ID に任せる。
- API キーが未設定のビルド（キーなしの開発ビルドや Web）は課金を無効化する。このとき設定画面に
  「Pro（テスト）」トグルが出て、Pro を手で切り替えて検証できる（ペイウォールは開けるが購入ボタンは出ない）。
  キーがあるビルドではトグルは出ず、購入と復元はペイウォールから行う。
- Pro の商品はコードに ID を持たず、RevenueCat の**現在の Offering**から取る（Lifetime 型のパッケージを優先、
  無ければ先頭）。価格や商品の差し替えはアプリを更新せずに RevenueCat 側で行える。

## セットアップ手順

1. **ストア側**
   - App Store Connect / Google Play Console で有料アプリ契約（口座・税務情報）を済ませる。
   - 消耗型（consumable）のアプリ内課金を 3 つ作る: `tip_small` / `tip_medium` / `tip_large`。
     価格はストア側で決める（画面はストアの価格表示をそのまま出す）。
   - Pro 用の非消耗型（non-consumable）の商品を 1 つ作る。
2. **RevenueCat 側**
   - プロジェクトを作り、iOS / Android のアプリを登録してストアと接続する。
   - 上の商品を取り込み、Entitlement `pro` を作って **Pro の商品だけ**を紐づける
     （応援課金の商品はどの Entitlement にも紐づけない）。
   - Offering を作って「現在の Offering（current）」にし、Pro の商品を **Lifetime** 型のパッケージとして入れる。
   - 各アプリの「公開 SDK キー」を控える。
3. **アプリ側**
   - `.env.example` を `.env.local` にコピーし、`EXPO_PUBLIC_REVENUECAT_IOS_API_KEY` /
     `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` を入れる。EAS ビルドでは EAS の環境変数に同名で登録する。
   - 課金はネイティブモジュールを使うため、動作確認は開発ビルド（`npm run android` / `npm run ios`、
     または EAS の development ビルド）で行う。Expo Go では RevenueCat のプレビューモードになり、
     実際の購入はできない。
   - サンドボックスで購入を試す: iOS は Sandbox アカウント、Android はライセンステスターを登録する。

## ペイウォールの方針

- 並べる特典は**実装済みの Pro 機能だけ**。ストア審査で未提供の機能を宣伝しないため、未実装の機能名は出さない。
  新しい Pro 機能を出したら `BENEFITS` に足す。
- **将来の機能を無料で付けるとは約束しない。** 文言は「一度の購入で、Pro の機能をずっと使えます」に留め、
  「今後追加する Pro 機能も追加料金なし」のような表現は使わない。将来のサブスク（クラウド同期など）や
  別売りの機能を出す余地を残すため（[pro-features](../specs/pro-features.md) #Pro パッケージング）。
- 「保存できるお店の数・決定モード・絞り込み・通知はずっと無料」を明記する（[pro-features](../specs/pro-features.md) の原則）。
- 決定モード・保存フローの途中からは開かない。入口はロック表示と設定だけ。
