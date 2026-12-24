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
- メタデータ: 連携元URL保存 + 手動補完（Google API 不使用。外部サイトのHTML/OGP/画像/本文は自動取得しない）
- 決定モード MVP: gacha / swipe / roulette / vote / ranking

実装前に [docs/architecture/overview.md](docs/architecture/overview.md) と該当 spec を読むこと。

## 現在の状況

`src/` 配下にプログラムのひな型（Expo Router 画面、ドメイン層、サービス層のスタブ）を作成済み。
DB / Repository 層（Drizzle マイグレーション、`LocalSqliteRepository` 各実装、匿名 owner_id 起動処理）は
実装済み。設定→「取り込み・書き出し」（`src/app/data-io.tsx`）に、取り込み（「バックアップから復元」＝
軽量CSV`importBackup`とフルバックアップ`importFullBackup`を自動判別、「Google Takeoutから追加」
＝`importBatch`。形式不一致はダイアログ案内）と書き出し（軽量CSV`exportRestaurantsToCsv`は無料、
画像base64同梱のフルバックアップ`exportFullBackup`＝`src/services/backup/`は Pro）がある。書き出し⇔復元は往復可能。
画像は `src/services/media/persistImage.ts` で永続領域へコピーしてから保存し（共有シートの画像も同様）、
DB には相対パス `images/<file>` で持つ。OS バックアップ（Android の対象に DB と画像を含める
`plugins/withAndroidBackupRules.js`）と owner_id の引き継ぎは [docs/architecture/data-backup.md](docs/architecture/data-backup.md)。Pro 課金の土台
（`user_settings.pro_entitlement` キャッシュ＋`src/services/entitlement/`。店舗数・殿堂入り・
タグ/ジャンル/エリアの作成数に上限は設けない）は実装済み。課金基盤（RevenueCat、`src/services/purchases/`）は接続済みで、
起動・復帰・購入/復元のたびにストアの Pro 状態をキャッシュへ同期する。応援課金（消耗型、設定→「開発を応援する」
＝`src/app/support.tsx`）と Pro のペイウォール（`src/app/pro.tsx`。統計/フルバックアップのロック表示と設定
「nomiico Pro」から開く。購入・復元はここ）も実装済み。API キー未設定のビルドでは課金を無効化し、
設定「Pro（テスト）」トグルで検証する（[docs/architecture/billing.md](docs/architecture/billing.md)）。
振り返り・統計ダッシュボード（`src/app/stats.tsx`＋`StatsRepository`。サマリー／眠っている行きたい／
訪問の推移／よく行く傾向／思い出ハイライトの5セクション。サマリーのみ無料、以降はProゲート。
入口は記録タブヘッダーのグラフアイコンと設定「振り返り（統計）」）は実装済み。
年間振り返り（`src/app/annual-review.tsx`＋純粋関数`buildAnnualReview`＝`src/domain/annualReview.ts`。
年の切り替え、まとめは無料・眠っていたのに行けたお店/一番通ったお店/あゆみ/ジャンル・エリア/写真と
シェア画像＝`react-native-view-shot`は Pro。入口は振り返り画面の最上部、docs/specs/annual-review.md）は実装済み。
リスト分け（`lists`/`restaurant_lists`＋`user_settings.active_list_id`、`SqliteListRepository`。
アクティブなリストは `SqliteRestaurantRepository` の一覧/候補抽出/検索の1か所で絞り、書き出しは
`ignoreActiveList`。ホーム・保存・探すのヘッダーにチップ＝`src/ui/ListSwitcher.tsx`、切り替えは
`switchActiveList`。今日の一店はリストごとに日次固定、新規保存・共有シート保存・Takeout取り込みは
いまのリストへ自動追加、店舗詳細/登録フォーム/探すの「まとめてリストに追加」で出し入れ、
整理画面`src/app/lists.tsx`。Pro、Pro でなくなっても切り替えは継続。docs/specs/lists.md）は実装済み。
ホーム画面ウィジェット「今日の一店」（Android のみ。`react-native-android-widget`、エントリ `index.js` で
Android のときだけ描画処理を登録、表示内容は純粋関数`buildTodayWidgetState`＝`src/domain/todayWidget.ts`で
ホームと同じ抽選、描画/更新は `src/widgets/`。Pro、docs/specs/widget.md）は実装済み。
リサーフェシング通知（`src/domain/resurfacingPlan.ts` の候補選定/通知枠＋`src/services/resurfacing.ts` の
`scheduleReminders`＋`src/services/notifications/`。起動・フォアグラウンド復帰で直近N件を入れ替え、
発火済みは `user_settings.resurfacing_plan` から次回起動時に `last_suggested_at` へ反映、タップで店舗詳細へ、
初回新規保存後に文脈付き許可シート、設定に ON/OFF・時間帯・1日上限。週次通知は未実装）は実装済み。
日常の使い勝手71項目（[docs/specs/feature-plan.md](docs/specs/feature-plan.md)、すべて無料）は実装済みで、実機確認の残りは
[docs/specs/implementation-progress.md](docs/specs/implementation-progress.md)。主な置き場所: 下書き「とりあえず保存／あとで整理」
＝`drafts`・`src/app/draft*.tsx`・`src/services/registration/`（登録・取り消し・追記・共有受信の振り分け・店舗統合
`mergeRestaurants`）、端末内OCR＝`modules/nomiico-ocr`＋`src/domain/parseRestaurantOcr.ts`、テキスト共有＝`src/services/share/`、
ガチャの引き直し・キープ・除外＝`src/domain/gachaRounds.ts`、検索結果からのガチャ＝`src/state/gachaRequestStore.ts`、
記録の検索とカレンダー＝`src/ui/Records*.tsx`、完了表示と取り消し＝`src/ui/Toast.tsx`、二重実行防止＝
`src/state/useSingleMutation.ts`、破棄確認＝`src/ui/useDiscardGuard.ts`、不要画像の整理＝`src/services/media/unusedImages.ts`、
端末内の表示設定＝`user_settings.preferences`。`restaurants` を参照する表を足したら `restaurantMergeRepository.ts`、画像の列を
足したら `imageReferenceRepository.ts` にも加えること（漏れると統合や画像整理でデータを失う）。
後続58項目（[docs/specs/follow-up/INDEX.md](docs/specs/follow-up/INDEX.md)、課金の区分は変えない）は実装済みで、実機確認の残りは
[進捗表](docs/specs/follow-up/implementation-progress.md)、判断は [docs/adr/follow-up/INDEX.md](docs/adr/follow-up/INDEX.md)。主な置き場所: ゴミ箱＝`trashRepository.ts`
（店と訪問は必ず `conditions.ts` の `liveRestaurant`・`liveVisit` を通して読む）、色付きピン＝`pinRepository.ts`・`src/domain/pins.ts`、共通の条件＝
`criteriaConditions.ts`・`criteriaParts.ts`、スマートリスト＝`src/domain/smartList.ts`、ショートカットとホームの並び＝`src/domain/shortcuts.ts`・
`homeLayout.ts`、抽選の選び方＝`drawMethod.ts`、決定履歴と取り消し＝`decisionRepository.ts`、手渡し＝`src/services/handoff.ts`、アプリロック＝
`src/services/lock/`、設定と履歴の復元＝`setupRepository.ts`。条件を保存する場所を足したら `conditionRepository.ts` にも加え、モーダルは
`src/ui/AppModal.tsx`、日付の表示は `src/ui/dateLabels.ts` を使うこと。
線引きは [docs/specs/pro-features.md](docs/specs/pro-features.md)、方針は
[docs/adr/0009-billing-and-entitlement.md](docs/adr/0009-billing-and-entitlement.md)。保存/手動登録（共有シート受信・
テキスト内 URL 抽出・共有/コピーテキストからの店名/住所解析＝`src/domain/sharedTextParse.ts`・
手動登録編集フォーム・保存タブ一覧）は実装済み。ホーム今日の一店（日次抽選・
スキップ即差し替え＋取り消し・記録うながしバナー・決定→外部マップの決定画面）は実装済み。
ガチャ（条件選択・スコア重み付き抽選・引き直し・候補ゼロ時の緩和提案・提案理由文・抽選モード
「1件おまかせ」/「3件から選ぶ」＝非復元抽選3候補から各カードの「ここにする」で決定）は実装済み。
スワイプ（条件選択フォームの共通化・スコア順キュー・kept/rejected 記録・Undo・途中終了・
最終候補のルーレット/一覧決定。ルーレットはガチャ同様のカード切替→減速演出あり）は実装済み。みんなで（投票制/順位制・人数設定・スマホ回しの受け渡し・
tally 集計・同点時のルーレット/手動決着。同点ルーレットはスワイプ/ガチャと共通の
`src/ui/RouletteSpinner.tsx` によるカード切替→減速の抽選演出付き）は実装済み。決定モード共通フィルタに殿堂入り・お気に入りのみ（favoriteOnly）・
訪問済み除外（excludeVisited）・訪問済みのみ（visitedOnly、既定は訪問済みも含む）条件と、行きたい度/個人的評価の
評価レンジ条件（0〜5の下限/上限、下限0・上限5は指定なし、0は未評価含む。候補ゼロ時の緩和提案対応）
あり。決定モードの候補/結果アイテムからは
表示専用の店舗プレビュー（restaurant-preview）を開ける。殿堂入り店舗は一覧/カードで
共通スタイル `hofSurface`（薄黄色地+金の枠線+弱いシャドウ、暖色背景から浮かせる）。
探すタブ（店名検索・詳細検索ダイアログ（決定モードと共通の評価レンジ条件あり）・検索履歴・お気に入り条件セット・ソート＝登録日時/更新日時/
行きたい度/個人的評価/予算/最終訪問日の昇順・降順、docs/specs/search-tab.md）は
実装済み。閲覧履歴（`view_history` テーブル。店舗詳細/プレビュー表示で記録、同一店舗は最新閲覧に
集約、上限100件、個別削除/全削除。導線は履歴タブ）は実装済み。訪問記録（visit-form での新規記録・記録タブからの編集）は実装済み。店舗削除
（保存/探すタブ一覧の長押し・店舗詳細・編集フォーム。訪問記録ごと物理削除）は実装済み。
一覧行・候補行は行きたい度(walk)/個人的評価(★)と殿堂入り(🏆)/お気に入り(♥)/訪問済み(✓)アイコン
（独立表示）を`src/ui/RestaurantIndicators.tsx` で共通表示する。評価マークは行きたい度=walk、
個人的評価=星(★)（`restaurants.personal_rating`、0=未評価）。お気に入りは段階評価ではなく
殿堂入りとは独立したフラグ（`restaurants.favorite`。殿堂入り=別格の一軍、お気に入り=好きな店）。
評価は常に5個並べて値の分だけ塗りつぶす5段階固定表示（Ionicons使用。決定モードの結果カード・
今日の一店も同様、`RatingSummaryRows`/`StarRating`）。配色は `src/ui/theme.ts` の共通トークン
（朱色基調・暖色背景。青系の直書きは廃止）を使い、殿堂入りはゴールド系で統一。
殿堂入り/お気に入り/訪問済みの ToggleBadge（`src/ui/RestaurantStatusToggles.tsx`）は押下時に一度だけ膨らんで戻る短いポップアニメーション付き
（reanimated）。殿堂入りバッジのアクティブ背景はゴールドのグラデーション+光沢
（expo-linear-gradient、`colors.goldGradient`）。
登録/編集フォームはヘッダ右にも保存ボタンあり。ホームの決定モード入口はモード別アクセント色の
アイコンバブル＋キャプション付きタイル。登録入口3ボタン（カメラ/保存済み画像/新規）はアイコン付き。今日の一店のカードタップで店舗詳細を開ける。
店舗詳細は店名・住所・連携元URLリンクをヘッダーに近接表示し、主アクションは下部固定バー、
管理系（編集/アーカイブ/削除）は最下部「管理」セクションの行ボタンとヘッダー「…」メニューの
両方に置く（シーンとタグは付加情報として評価系の後ろに分けて表示）。店舗詳細では行きたい度・個人的評価・殿堂入り/お気に入り/訪問済みをその場で変更でき
（行った後の記録を短くするため）、それ以外の項目は編集フォームで変える。訪問履歴は直近3件のみ表示し、全件は restaurant-visits 画面で見る。
店舗メモ（restaurants.memo。訪問記録のメモとは別）を登録フォームで編集し詳細/プレビューに表示する。
訪問記録の「行った日」はカレンダー選択（`src/ui/DatePickerField.tsx`、未来日不可）。
登録フォームも店名/住所/URLを先頭に近接配置し、シーン・タグは後方。
タグのプリセットはシーン(situation)のみで汎用プリセットは廃止、未選択タグの同時表示は
最大10件（残りは検索で絞り込み）。ジャンル・エリアはタグと同形の「マスタ + 多対多」
（`genres`/`areas` テーブルと `restaurant_genres`/`restaurant_areas`、アイコン/色付き、1店舗に複数付与可）。
登録フォームはジャンル・エリアともタグ同様の複数選択UIから新規作成でき、ジャンルのみプリセット5種を
シード（エリアはプリセットなし）。プリセット（システムジャンル/シーンタグ）は初回起動時の一度きり
シードで、以降は再シードしない（`user_settings.presets_seeded_at`）ため、ユーザーが削除・改名しても
復活しない。設定画面から「ラベルの整理」（ジャンル/エリア/タグの追加・改名・アイコン/色変更・削除。
削除時は使用店舗数付きの確認ダイアログ必須）を開ける。
決定モード共通フィルタと探すタブの詳細検索にはジャンル/エリア/汎用タグの絞り込みセクションあり
（`genreIds`/`areaIds`/`tagIds` それぞれ OR 一致）。店舗詳細は登録画像を最上部に表示。タブ4つ・ホームの設定歯車・決定モード入口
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
