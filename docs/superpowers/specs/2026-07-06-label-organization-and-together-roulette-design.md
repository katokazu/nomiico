# ラベル整理機能 と みんなで決める同点ルーレット演出 — 設計

作成日: 2026-07-06

## 目的 / スコープ

2つのまとまった改善を扱う。

1. **ラベルの整理機能**: ジャンル・エリア・タグを「マスタとして整理（追加・改名・アイコン/色変更・削除）」できるようにする。あわせて **ジャンルとエリアをタグ型の多対多へ格上げ**（現状はどちらも1店舗1つ）する。削除は全店舗から当該ラベルを外すため、必ず確認ダイアログを出す。
2. **みんなで決めるの同点ルーレット演出**: 「みんなで」で同点になりルーレットで決着する際、スワイプモードと同じ抽選アニメーション（候補カードの高速切替→減速）を表示する。

北極星（決めて行くことに最適化）に照らし、これらは「保存済みラベルを育てて決めやすくする」保守機能であり、店集めの促進ではない。

## 現状整理

| ラベル | 保存形（現状） | マスタ | 整理UI |
| --- | --- | --- | --- |
| ジャンル | `restaurants.genre`（名前文字列・単一） | `genres`（icon/color/is_system） | なし |
| タグ | `restaurant_tags`（多対多） | `tags`（category/icon/color/is_system） | なし（フォーム内の新規作成のみ） |
| エリア | `restaurants.area`（自由文字列・単一） | **なし** | なし |

**変更後は3つとも「マスタ + 多対多リンク」に統一する**（タグの `tags` + `restaurant_tags` と同じ形）。ジャンルは現状「名前で店舗に紐づく」ため改名/削除に店舗側の追従が要るが、M2M 化でその特殊処理が不要になり、タグと同じ CASCADE 削除で揃う。

- プリセット（システムジャンル5種・シーンタグ7種）は `bootstrapDatabase` で **毎起動再シード** される。このため「削除しても復活する」＝ユーザーの「ジャンルが削除できない」の根本原因。

## 1. データモデル変更

### 1-1. ジャンル・エリアの多対多化

タグの `tags` / `restaurant_tags` を手本に、ジャンルとエリアを同じ構造へそろえる。

- **`areas` テーブル新設**（`genres` と同形）
  - `id TEXT PK` / `owner_id TEXT NOT NULL FK app_user.id` / `name TEXT NOT NULL` / `icon TEXT` / `color TEXT` / `is_system INTEGER NOT NULL default 0` / `created_at TEXT NOT NULL`
  - `UNIQUE(owner_id, name)`
- **`restaurant_genres` テーブル新設**（`restaurant_tags` と同形）
  - `restaurant_id TEXT NOT NULL FK restaurants.id ON DELETE CASCADE`
  - `genre_id TEXT NOT NULL FK genres.id ON DELETE CASCADE`
  - `PK(restaurant_id, genre_id)`、`INDEX idx_restaurant_genres_genre (genre_id)`
- **`restaurant_areas` テーブル新設**（同上、`area_id` 版）
  - `PK(restaurant_id, area_id)`、`INDEX idx_restaurant_areas_area (area_id)`
- **`restaurants.genre` / `restaurants.area` 列を廃止**。
- `genres` テーブル（マスタ）は既存を流用。`areas` は新設。エリアにプリセットは持たない（地域名に普遍的な初期値は無い）。ジャンルのプリセット5種は既存どおり。

### 1-2. マイグレーション（データ移行を含む）

新規マイグレーションで以下を順に行う（pure SQL）。

1. `areas` / `restaurant_genres` / `restaurant_areas` を作成。
2. **ジャンル**: `restaurants.genre` の distinct 非空値のうち `genres` マスタに未登録のものを owner ごとに追加（旧データの自由文字列を救済）。その後 `restaurant_genres` に `restaurants.genre = genres.name AND same owner` でリンク。
3. **エリア**: `restaurants.area` の distinct 非空値を owner ごとに `areas` へバックフィルし、`restaurant_areas` にリンク。
   - 新規マスタ行の `id` は `lower(hex(randomblob(16)))`、`created_at` は `strftime('%Y-%m-%dT%H:%M:%fZ','now')`、`is_system=0`。
4. `restaurants.genre` / `restaurants.area` 列を DROP（expo-sqlite 同梱の SQLite は `ALTER TABLE ... DROP COLUMN` 対応）。

`presets_seeded_at` 列の追加（下記1-3）も同マイグレーション、または別マイグレーションで追加する。

### 1-3. プリセット再シードを「初回一度だけ」に変更

- `user_settings` に `presets_seeded_at TEXT`（NULL可）を追加。
- `bootstrapDatabase`: `presets_seeded_at` が NULL のときのみ `seedSystemTags()` / `seedSystemGenres()` を実行し、完了後に現在時刻を記録。以降は再シードしない。
- これにより、整理メニューでプリセットを削除・改名しても復活しなくなる。
- 既存インストールは初回起動時に NULL のため一度だけ再シード（`onConflict` で冪等・重複なし）→ マーカー記録。以後固定。

## 2. ドメイン型・リポジトリ

### 2-1. 型

- `Area { id; name; icon?; color?; isSystem }` を追加（`Genre` と同形）。
- `Restaurant.genre?: string` を廃止し **`Restaurant.genres: Genre[]`**、`Restaurant.area?: string` を廃止し **`Restaurant.areas: Area[]`** を追加（`tags: Tag[]` と同形）。
- `CandidateFilter.genre?: string` → **`genreIds?: string[]`**、`CandidateFilter.area?: string` → **`areaIds?: string[]`**（`tagIds` と同じ OR 一致）。
- `RestaurantSearchCriteria.genre?: string` → **`genreIds?: string[]`**、`.area?: string` → **`areaIds?: string[]`**。

### 2-2. リポジトリ

- **`AreaRepository` 新設**
  - `listAreas(): Promise<AreaWithCount[]>`（使用店舗数付き）
  - `createArea(name, icon?, color?)` / `updateArea(id, patch)` / `deleteArea(id)`（`restaurant_areas` は CASCADE）
  - `setRestaurantAreas(restaurantId, areaIds)`（`setRestaurantTags` と同形）
- **`GenreRepository` を M2M に合わせて改修**（旧: 名前追従。新: タグと同じ）
  - `listGenres(): Promise<GenreWithCount[]>`（使用店舗数付き）
  - `createGenre` は既存。`updateGenre(id, patch)`（マスタ改名/アイコン/色のみ。店舗側追従は不要）
  - `deleteGenre(id)`（`restaurant_genres` は CASCADE。旧設計の `restaurants.genre` NULL 化は不要）
  - `setRestaurantGenres(restaurantId, genreIds)` を追加
- **`TagRepository` 追加メソッド**
  - `listTags` は使用店舗数付き
  - `updateTag(id, patch)` / `deleteTag(id)`（`restaurant_tags` は CASCADE）

使用店舗数（count）は整理画面の各行表示と削除確認ダイアログの文言に使う。

### 2-3. マッパー

- `mappers.ts` に `toArea`（`toTag` と同形。`Genre` 用の `toGenre` は既存を集約）、`loadGenresByRestaurantId` / `loadAreasByRestaurantId`（`loadTagsByRestaurantId` と同形の N+1 回避）を追加。
- `toRestaurant` は `genres` / `areas` を受け取る形に拡張。`toRestaurantsWithTags` / `toRestaurantWithTags` を genres・areas も同時ロードするよう拡張（関数名は現行踏襲、内部で3リレーションをまとめてロード）。

## 3. 整理UI

### 3-1. 入口

- `settings.tsx` の「データ」セクションに行を追加：**「ラベルの整理（ジャンル・エリア・タグ）」** → `/organize` へ push（閲覧履歴と同じ導線）。

### 3-2. 画面（新規 `src/app/organize.tsx`）

- 上部にセグメント切替（ジャンル / エリア / タグ）。下に一覧。
- 各行: アイコン + 色 + 名前 + 「◯店舗」。行タップで編集。上部に「＋ 追加」。
- 編集: 名前 TextInput + アイコン選択 + 色選択（`GenreSelector` の creator UI を流用）。保存 / 削除ボタン。
- **削除は必ず確認ダイアログ**（`Alert.alert`）。文言例:
  > 「このジャンルは 3 店舗に付いています。削除すると、その 3 店舗すべてからジャンルが外れます。元に戻せません。」
  - 0店舗のときは「まだどの店舗にも付いていません。削除しますか？」に切替。
- ジャンル/エリア/タグは同形のため、**汎用の一覧エディタコンポーネント + 3つのリポジトリアダプタ**で実装し重複を避ける。タグはカテゴリ（シーン/その他）で見出しを分けて表示、追加は `custom` として作成。

## 4. 登録/編集フォーム（`restaurant-form.tsx`）

- ジャンル欄を単一選択（`GenreSelector`）から **複数選択UI（`TagSelector` 相当）** に置換。状態は `selectedGenreIds: string[]`。保存時に `setRestaurantGenres(savedId, selectedGenreIds)`。
- エリア欄を単一入力（`SearchableOptionInput`）から **複数選択UI（`TagSelector` 相当）** に置換。状態は `selectedAreaIds: string[]`。保存時に `setRestaurantAreas(savedId, selectedAreaIds)`。
  - ジャンル・エリア・タグの複数選択UIは、その場で新規作成（アイコン/色付き）できる `TagSelector` パターンに統一する。`GenreSelector`（単一選択）は役割を終えるため撤去、または汎用セレクタへ集約。
- フォーム下部に **小さな注意書き** を1行追加（既存 `hint` の近く）:
  > 「ジャンル・エリア・タグの名前変更や削除は、設定 →『ラベルの整理』からまとめてできます。」

## 5. フィルタ・検索・表示

- 決定モード共通フィルタ（`CandidateFilterForm`）: ジャンル・エリアを単一入力から `genreIds` / `areaIds` の複数選択（タグ同様）へ。
- 詳細検索（`SearchCriteriaDialog`）: 同様に `genreIds` / `areaIds` へ。
- `restaurantRepository.pickCandidates` / `search`: `genre`/`area`（eq）を `genreIds`/`areaIds`（`restaurant_genres`/`restaurant_areas` の OR 一致、`restaurantIdsWithAnyTag` と同パターンの `restaurantIdsWithAnyGenre` / `restaurantIdsWithAnyArea`）へ。
- `searchCriteria.ts`（`normalizeCriteria`）と `candidateFilterCriteria.ts`（`normalizeCandidateFilter`）を `genreIds`/`areaIds` 対応に。旧 `genre`/`area` フィールドを持つ保存済み条件は正準化時に無視（stale として落とす）。
- 表示側の meta 連結（`RestaurantListRow`、`restaurant/[id].tsx`、`restaurant-preview.tsx`、`decide/*` のカード/行、`records.tsx`、`view-history.tsx` など `restaurant.genre` / `restaurant.area` 参照箇所）を `restaurant.genres.map(g => g.name)` / `restaurant.areas.map(a => a.name)` を連結する形に置換。
- `saveService.ts` の genre/area 取り扱いを M2M 経由へ移す（`saveManual` / `updateManual` は genre/area 文字列を扱わなくなり、リンク設定はフォーム側が `setRestaurant*` で行う）。

## 6. みんなで決める 同点ルーレット演出

- スワイプの `RouletteSpinner`（`swipe.tsx` 内ローカル定義）を **共有コンポーネント `src/ui/RouletteSpinner.tsx`** に切り出す（props `{ candidates: Restaurant[]; onDone: () => void }`、演出定数・スタイルも移動）。`swipe.tsx` はこれを import して自前定義を削除。
  - スピナー内の表示（現状 `restaurant.genre` を表示）は M2M 化に合わせて `restaurant.genres` の先頭/連結へ調整。
- `together.tsx` の `ResultView`（同点時）:
  - `roulettePick: Restaurant | null` と `rouletteSpinning: boolean` の state を追加。
  - 「ルーレットで決める」押下で `pick = uniformPick(winners)` を決め、`winners.length > 1` なら spinner を表示、1件以下なら即 `complete`（スワイプと同じ分岐）。
  - spinning 中は `<RouletteSpinner candidates={winners} onDone={() => completeMutation.mutate(roulettePick.id)} />` を全面表示。
  - `completeMutation` の `onError` で `rouletteSpinning=false` に戻す。
- 結果自体は演出前に確定済み（等確率 `uniformPick`）で、演出は見た目のみ。挙動の公平性は変えない。

## 7. ドキュメント・テスト

- `docs/database/schema.md`: `areas` / `restaurant_genres` / `restaurant_areas` 追加、`restaurants.genre` / `restaurants.area` 廃止、`presets_seeded_at` 追記、削除規則にラベル削除を追記。
- `AGENTS.md` の「現在の状況」記述をジャンル/エリアのM2M化・整理機能・同点ルーレット演出に合わせて更新。
- 関連 spec（`docs/specs/search-tab.md`、決定モード共通フィルタ、`decide-flow.md` の同点決着）を更新。
- テスト: `restaurantRepository.test.ts`（genre/area→genreIds/areaIds フィルタ）、`searchCriteria.test.ts` / `savedSearchRepository.test.ts`（*Ids 正準化）、新規 `areaRepository.test.ts`、`genreRepository.test.ts` / `tagRepository.test.ts` に update/delete/setRestaurant* のテスト、マイグレーションのバックフィル確認。

## 実装順序（安全のための段階分け）

1. **プリセット再シードの一度きり化**（`presets_seeded_at`）— 独立して先に入れられる小変更。
2. **ジャンル・エリアの M2M 化**（テーブル/マイグレーション/バックフィル/型/リポジトリ/マッパー）。
3. **フォーム・フィルタ・検索・表示の *Ids 対応**（ジャンル/エリアの複数選択UI統一、`genre`/`area` 文字列参照の一掃）。
4. **整理機能**（update/delete/count + `/organize` + 設定入口 + 確認ダイアログ + フォーム注意書き。ジャンル/エリア/タグの3タブ）。
5. **みんなで同点ルーレット演出**（`RouletteSpinner` 共有化 + `together.tsx`）— 他と独立。

各段階で `npm run typecheck` と `npm test` を通す。

## 非対象（YAGNI）

- ジャンル/エリアの階層化・地図連携・緯度経度。
- ラベルの並び替え保存（表示順のカスタム保存）。
- タグのカテゴリ新設や `situation` 以外のカテゴリ管理UI（既存カテゴリの範囲で扱う）。
- 複数端末同期に関わる整合（ローカルファーストの現状踏襲）。
