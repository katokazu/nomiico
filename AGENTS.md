# AGENTS.md

このファイルは、このリポジトリで作業するAIコーディングエージェント向けの入口です。

このファイルは短く保ってください。詳細な指示は `docs/` 配下に置き、必要なときだけ読み込んでください。

## 守るべき原則
- 基本的に日本語でドキュメントを記述すること
- ファイル名やソースコード、プログラム的な値や固有名詞、変数名などは英語で構わない。
- 文字エンコーディングはUTF-8とすること。
- 改行コードはLFとすること。

## 最初に読むもの

1. タスクに合う文書を探すために [docs/INDEX.md](docs/INDEX.md) を読む。
2. プロダクト、UX、機能に関する作業の前に [docs/domain/product-overview.md](docs/domain/product-overview.md) を読む。
3. コード編集や仕様追加の前に、関連領域の `INDEX.md` を読む。

## プロダクトの北極星

このプロジェクトはレストラン検索アプリではありません。保存した「行きたい場所」を、今日どこに行くかの実際の決定へ変えるためのアプリです。

中心原則:

> 店を集めることに最適化しない。決めて行くことに最適化する。

## デフォルトの振る舞い

- 小さく焦点の合った変更を優先する。
- ユーザーが明示的に拡張を求めない限り、MVPスコープを絞る。
- プロダクト挙動、アーキテクチャ、データモデル、規約が変わる場合は関連ドキュメントを更新する。
- 将来の実装に影響する判断はADRに記録する。
- Googleマップ、Instagram、食べログの弱いクローンにしない。

## ドキュメント記述ルール

- `AGENTS.md` および `docs/` 配下の各ドキュメントは日本語で記述する。
- コード識別子、ファイル名、API名、enum値など、実装上の意味を持つ英語は必要に応じてそのまま残す。

## プロダクト判断チェックリスト

機能を追加する前に、次を確認してください。

- 保存が速くなるか。
- 決めやすくなるか。
- 古い保存候補が再浮上しやすくなるか。
- 不要な入力を避けているか。
- 実際の訪問につながるか。
- 思い出が自然に蓄積されるか。

## ドキュメントマップ

- [docs/INDEX.md](docs/INDEX.md): ドキュメントの入口
- [docs/domain/INDEX.md](docs/domain/INDEX.md): プロダクトと事業文脈
- [docs/specs/INDEX.md](docs/specs/INDEX.md): 機能仕様とUXフロー
- [docs/domain-models/INDEX.md](docs/domain-models/INDEX.md): ドメインオブジェクトと用語
- [docs/architecture/INDEX.md](docs/architecture/INDEX.md): システムアーキテクチャ
- [docs/database/INDEX.md](docs/database/INDEX.md): スキーマと永続化
- [docs/api/INDEX.md](docs/api/INDEX.md): API契約
- [docs/patterns/INDEX.md](docs/patterns/INDEX.md): 実装パターン
- [docs/testing/INDEX.md](docs/testing/INDEX.md): テスト戦略
- [docs/standards/INDEX.md](docs/standards/INDEX.md): コーディングとドキュメントの標準
- [docs/adr/INDEX.md](docs/adr/INDEX.md): アーキテクチャ判断記録

## 技術・方針（決定済み、[docs/adr/INDEX.md](docs/adr/INDEX.md)）

- プラットフォーム: Expo / React Native（モバイル）
- データ: 端末ローカル SQLite ファースト（将来 Supabase 同期シーム）
- 認証: 匿名ローカル → 任意昇格
- メタデータ: OGP + 連携元保存 + 手動補完（無料運用、Google API 不使用）
- 決定モード MVP: gacha / swipe / roulette / vote / ranking

実装前に [docs/architecture/overview.md](docs/architecture/overview.md) と該当 spec を読むこと。

## 現在の状況

`src/` 配下にプログラムのひな型（Expo Router 画面、ドメイン層、サービス層のスタブ）を作成済み。
DB / Repository 層（Drizzle マイグレーション、`LocalSqliteRepository` 各実装、匿名 owner_id 起動処理）は
実装済み（`imports`＝CSV 取り込みのみ後続フェーズとして未実装）。保存/手動登録（共有シート受信・
テキスト内 URL 抽出・手動登録編集フォーム・保存タブ一覧）は実装済み。ホーム今日の一店（日次抽選・
スキップ即差し替え＋取り消し・記録うながしバナー・決定→外部マップの決定画面）は実装済み。
ガチャ（条件選択・スコア重み付き抽選・もう一回・候補ゼロ時の緩和提案・提案理由文）は実装済み。
スワイプ（条件選択フォームの共通化・スコア順キュー・kept/rejected 記録・Undo・途中終了・
最終候補のルーレット/一覧決定）は実装済み。みんなで（投票制/順位制・人数設定・スマホ回しの受け渡し・
tally 集計・同点時のルーレット/手動決着）は実装済み。決定モード共通フィルタに殿堂入り・
訪問済み除外（excludeVisited、既定は訪問済みも含む）条件あり。決定モードの候補/結果アイテムからは
表示専用の店舗プレビュー（restaurant-preview）を開ける。殿堂入り店舗は一覧/カードで薄黄色背景。
探すタブ（店名検索・詳細検索ダイアログ・検索履歴・お気に入り条件セット、docs/specs/search-tab.md）は
実装済み。訪問記録（visit-form での新規記録・記録タブからの編集）は実装済み。店舗削除
（保存/探すタブ一覧の長押し・店舗詳細・編集フォーム。訪問記録ごと物理削除）は実装済み。
一覧行・候補行は行きたい度(walk)/お気に入り度(♥)/個人的評価(★)と殿堂入り/訪問済みアイコン
（独立表示）を`src/ui/RestaurantIndicators.tsx` で共通表示する。評価マークは行きたい度=walk、
お気に入り度=ハート(♥)、個人的評価=星(★)（`restaurants.personal_rating`、0=未評価）。
評価は常に5個並べて値の分だけ塗りつぶす5段階固定表示（Ionicons使用。決定モードの結果カード・
今日の一店も同様、`RatingSummaryRows`/`StarRating`）。配色は `src/ui/theme.ts` の共通トークン
（朱色基調・暖色背景。青系の直書きは廃止）を使い、殿堂入りはゴールド系で統一。
殿堂入り/訪問済みの ToggleBadge は押下時にポップする拡大アニメーション付き（reanimated）。
登録/編集フォームはヘッダ右にも保存ボタンあり。ホームの決定モード入口はモード別アクセント色の
アイコンバブル＋キャプション付きタイル。登録入口3ボタン（カメラ/保存済み画像/新規）はアイコン付き。今日の一店のカードタップで店舗詳細を開ける。
店舗詳細は店名・住所・連携元URLリンクをヘッダーに近接表示し、主アクションは下部固定バー、
管理系（編集/アーカイブ/削除）は最下部「管理」セクションの行ボタンとヘッダー「…」メニューの
両方に置く（タグは付加情報として評価系の後ろ）。店舗詳細は表示専用で、評価・殿堂入り・訪問済みの
変更は編集フォームに集約。訪問履歴は直近3件のみ表示し、全件は restaurant-visits 画面で見る。
店舗メモ（restaurants.memo。訪問記録のメモとは別）を登録フォームで編集し詳細/プレビューに表示する。
訪問記録の「行った日」はカレンダー選択（`src/ui/DatePickerField.tsx`、未来日不可）。
登録フォームも店名/住所/URLを先頭に近接配置し、シーン・タグは後方。
タグのプリセットはシーン(situation)のみで汎用プリセットは廃止、未選択タグの同時表示は
最大10件（残りは検索で絞り込み）。ジャンルはマスタ管理（`genres` テーブル。アイコン/色付きで
タグ同様に登録フォームから新規作成でき、プリセット5種をシード。`restaurants.genre` は名前文字列のまま）。
決定モード共通フィルタと探すタブの詳細検索には汎用タグの絞り込みセクションあり（シーンと同じ
`tagIds` で OR 一致）。店舗詳細は登録画像を最上部に表示。タブ4つ・ホームの設定歯車・決定モード入口
（等幅の大型タイル）は Ionicons アイコン付き。スワイプは左右フリック対応の縦長大型カード
（gesture-handler + reanimated、`GestureHandlerRootView` をルート `_layout` に設置）。
ガチャは「抽選中…」のカード高速切替→減速の抽選演出あり。決定画面（decide/result、
全モード共通の合流先）は画像・評価・メタ・住所・タグ付きのサマリカード表示でタップでプレビューへ。
スワイプは振り分け中の「中断してやり直す」でセッション cancel→条件選択へ戻れる。
店舗詳細は店名タップで Google マップを開ける（buildExternalMapUrl）。URL は複数登録可
（フォームの URL 欄リストで追加/削除、保存時に空欄を除いた先頭が source_url・残りが
restaurants.extra_urls の JSON 配列。詳細/プレビューは全 URL を表示し、外部マップは全 URL から
Google マップ URL を探す）。登録フォームの殿堂入り/訪問済みは中央寄せの正方形タイル
（ToggleBadge）。構成は
[docs/patterns/implementation-patterns.md](docs/patterns/implementation-patterns.md) を参照。
