# データベーススキーマ案

対象: 端末ローカル SQLite（[ADR 0002](../adr/0002-local-first-with-sync-seam.md)）。ORM は Drizzle。将来の Postgres / Supabase 移行を見据え、型・命名は両対応で素直なものにする。

## 設計方針

- 全ユーザーデータ行に `owner_id` を持たせる（[ADR 0003](../adr/0003-anonymous-auth-upgrade.md)）。MVP では単一ローカルユーザーだが、将来の同期で所有境界を壊さないため最初から付与する。
- ID は UUID v4 文字列（`TEXT`）。SQLite に自然で、リモート同期時に衝突しない。
- 日時は **UTC の ISO8601 文字列**（`TEXT`）で統一保存し、表示時にローカルへ変換する。
- メタデータは「構造化カラム + 生データ JSON」の両方を持つ。構造化カラムは検索・フィルタ用、`raw_metadata` はインポート補助情報などを将来再解析できるよう保全する。外部サイトの OGP / HTML は自動取得しない（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- 真偽値は SQLite に boolean が無いため `INTEGER`（0/1）。

## 命名 / 規約

- テーブル: snake_case 複数形。カラム: snake_case。
- 外部キーは `<entity>_id`。
- 状態は `archived`（店舗）/ セッション `status` で表す。店舗と訪問の削除だけは、ゴミ箱として `deleted_at` で論理削除する
  （[ADR F-0002](../adr/follow-up/0002-trash-and-restore.md)）。読み取りは必ず `conditions.ts` の `liveRestaurant`・`liveVisit` を通す。

## テーブル

初期候補となるテーブル:

### app_user

ローカル匿名ユーザー（通常 1 行）。

| カラム         | 型   | 制約     | 説明                                    |
| -------------- | ---- | -------- | --------------------------------------- |
| id             | TEXT | PK       | owner_id（UUID）                        |
| display_name   | TEXT | NULL可   | 任意の表示名                            |
| created_at     | TEXT | NOT NULL | 生成日時(UTC ISO8601)                   |
| remote_user_id | TEXT | NULL可   | 将来のリモート ID（昇格時にマッピング） |

### user_settings

設定画面（[home-and-decision-ux](../specs/home-and-decision-ux.md) §設定）と通知（[resurfacing](../specs/resurfacing.md)）の永続化。owner ごとに 1 行（初回起動で既定値をシード）。

| カラム                  | 型      | 制約                        | 説明                                                                                                        |
| ----------------------- | ------- | --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| owner_id                | TEXT    | PK, FK app_user.id          | 所有者（1:1）                                                                                               |
| notifications_enabled   | INTEGER | NOT NULL, default 1         | 通知 ON/OFF（OS 許可とは別のアプリ内トグル）                                                                |
| notify_times            | TEXT    | NULL可                      | 通知する時間帯（JSON 配列, 例 `["11:00","17:00"]`）                                                         |
| notify_max_per_day      | INTEGER | NOT NULL, default 1         | 1 日あたり通知上限（[resurfacing](../specs/resurfacing.md)）                                                |
| resurface_after_days    | INTEGER | NOT NULL, default 90        | 寝かせ再浮上のしきい日数（[resurfacing](../specs/resurfacing.md)）                                          |
| notif_permission_status | TEXT    | NOT NULL, default `unasked` | enum: `unasked`/`granted`/`denied`/`deferred`。初回保存後シートの状態（[save-flow](../specs/save-flow.md)） |
| presets_seeded_at       | TEXT    | NULL可                      | プリセット(システムタグ/ジャンル)を初回一度だけシードするためのマーカー。NULL のときのみ起動時にシードし、完了後に現在時刻を記録する。以降は再シードしない |
| resurfacing_plan        | TEXT    | NULL可                      | 先行スケジュール済みリサーフェシング通知の計画（JSON 配列: restaurantId/kind/fireAt/title/body/notificationId）。次回起動時に発火済み分を `restaurants.last_suggested_at` へ反映する（[resurfacing](../specs/resurfacing.md)） |
| active_list_id          | TEXT    | NULL可                      | いま選んでいるリスト（[lists](../specs/lists.md)）。NULL =「すべて」。FK は張らず、指す先のリストが無ければ NULL として扱う |
| preferences | TEXT | NULL可 | 端末内の表示設定（JSON、`AppPreferences`）。並び順・表示形式・最近使ったタグ・動きの軽減・最終書き出し日時・前回のガチャ条件、登録フォームの並び（`formLayout`）・初期値（`formDefaults`）・テンプレート（`formTemplates`）、一覧の表示項目（`listFields`）、ホームの並び（`homeLayout`）、ショートカット（`shortcuts`）、手渡しの設定と手渡し中の印（`handoff`・`handoffActive`）、登録中に裏へ回ったときの入力の控え（`unsavedForm`）など。未設定のキーは既定の動き |
| updated_at              | TEXT    | NOT NULL                    | 更新日時(UTC)                                                                                               |

- `notif_permission_status = unasked` の間は、初回保存完了後に文脈付き許可シートを出す。`deferred`（あとで）はシート再提示を抑制し、設定からはいつでもオンにできる。

### restaurants

ユーザーが保存した「行きたい候補」。完全な店舗マスタではない（[restaurant model](../domain-models/restaurant.md)）。

| カラム            | 型      | 制約                                            | 説明                                                                       |
| ----------------- | ------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| id                | TEXT    | PK                                              | UUID                                                                       |
| owner_id          | TEXT    | NOT NULL, FK app_user.id                        | 所有者                                                                     |
| name              | TEXT    | NOT NULL                                        | 店名（未取得時は仮名 or URL ホスト名で暫定）                               |
| search_name       | TEXT    | NOT NULL, default `''`                          | 店名検索用の正規化文字列（NFKC + lower）。検索時に毎行 `lower(name)` を計算しない |
| source_url        | TEXT    | NULL可                                          | 連携元 URL（手動登録時は NULL 可）                                         |
| source_type       | TEXT    | NOT NULL                                        | enum: `instagram`/`googlemap`/`tabelog`/`line`/`web`/`screenshot`/`manual` |
| normalized_url    | TEXT    | NULL可                                          | 重複判定用に正規化した URL                                                 |
| extra_urls        | TEXT    | NULL可                                          | 2件目以降の URL（JSON 配列）。1件目は source_url                           |
| search_text | TEXT | NOT NULL, default '' | 住所・店舗メモの正規化済み本文（横断検索用。`src/domain/searchText.ts`） |
| phone | TEXT | NULL可 | 電話番号（入力した表記のまま） |
| business_status | TEXT | NULL可 | `closed`=閉業 / `suspended`=休業。NULL=営業中または未確認。候補・通知・ウィジェットから外す |
| pinned_at | TEXT | NULL可 | ピン留めした日時（[ADR 0017](../adr/0017-pinned-restaurants.md)）。NULL=未ピン |
| pin_release_kind | TEXT | NULL可 | 通常ピンの解除方法（`PIN_RELEASE_KINDS`）。NULL=手動 |
| pin_expires_at | TEXT | NULL可 | 通常ピンが外れる日時（UTC）。この時刻以降は未ピンとして読む |
| pins_changed_at | TEXT | NULL可 | ピンを最後に変えた日時。訪問の取り消しで、外れたピンを戻してよいかの判定に使う |
| deleted_at | TEXT | NULL可 | ゴミ箱に入れた日時。NULL の行だけを通常の画面・集計・抽選で読む |
| deletion_id | TEXT | NULL可 | 1回の削除操作のまとまり。店を戻すとき、一緒に消した訪問だけを戻す |
| restore_until | TEXT | NULL可 | 復元できる期限の目安（表示用。期限による自動消去はしない） |
| nickname | TEXT | NULL可 | 自分だけの呼び名。店名の代わりにはせず、一覧・詳細で添える。共有・手渡し中は出さない |
| search_nickname | TEXT | NOT NULL, 既定 '' | 愛称の検索用キー（`search_name` と同じ正規化） |
| emoji | TEXT | NULL可 | 店の絵文字1つ。写真が無いときの代わりの絵に使う |
| url_labels | TEXT | NULL可 | URL の名前と用途（JSON、キーは URL）。`src/domain/urlLabels.ts` |
| thumbnail_url     | TEXT    | NULL可                                          | 表紙の写し。元は `restaurant_photos` の先頭で、`writePhotos` が一緒に更新する |
| nearest_station   | TEXT    | NULL可                                          | 最寄駅                                                                     |
| address           | TEXT    | NULL可                                          | 住所                                                                       |
| price_range       | TEXT    | NULL可                                          | 予算上限の数値文字列（固定選択、`src/domain/priceRange.ts`。旧データは自由文字列） |
| memo              | TEXT    | NULL可                                          | 店舗メモ（行く前に見返す自由記述。訪問記録の memo とは別）                 |
| desire_level      | INTEGER | NOT NULL, default 3                             | 行きたい度 1..5                                                            |
| favorite          | INTEGER | NOT NULL, default 0                             | お気に入り（0/1）。殿堂入りとは独立した「好きな店」の目印                  |
| personal_rating   | INTEGER | NOT NULL, default 0                             | 個人的評価 0..5（0=未評価。星マークの総合点）                              |
| hall_of_fame      | INTEGER | NOT NULL, default 0                             | 殿堂入り 0/1                                                               |
| visited           | INTEGER | NOT NULL, default 0                             | 0/1                                                                        |
| visit_count       | INTEGER | NOT NULL, default 0                             | 訪問回数                                                                   |
| archived          | INTEGER | NOT NULL, default 0                             | 0/1                                                                        |
| raw_metadata      | TEXT    | NULL可                                          | インポート補助情報など(JSON 文字列)                                         |
| import_batch_id   | TEXT    | NULL可, FK import_batches.id ON DELETE SET NULL | CSV 取り込み元（[csv-import](../specs/csv-import.md)、Undo 用）            |
| created_at        | TEXT    | NOT NULL                                        | 保存日時(UTC)                                                              |
| updated_at        | TEXT    | NOT NULL                                        | 更新日時(UTC)                                                              |
| last_suggested_at | TEXT    | NULL可                                          | 最後に提案した日時                                                         |
| last_visited_at   | TEXT    | NULL可                                          | 最終訪問日時                                                               |

インデックス:

- `idx_restaurants_owner` (owner_id)
- `idx_restaurants_owner_archived_visited` (owner_id, archived, visited) — 候補抽出の主クエリ用
- `idx_restaurants_owner_archived_updated` (owner_id, archived, updated_at) — 探すタブ既定ソート用
- `idx_restaurants_owner_archived_created` (owner_id, archived, created_at) — 保存順/寝かせ候補用
- `idx_restaurants_owner_archived_search_name` (owner_id, archived, search_name) — 店名検索用
- `idx_restaurants_owner_archived_hof` (owner_id, archived, hall_of_fame) — 殿堂入り条件用
- `idx_restaurants_owner_archived_desire` (owner_id, archived, desire_level) — 行きたい度ソート/候補プール用
- `idx_restaurants_owner_archived_favorite` (owner_id, archived, favorite) — お気に入り絞り込み用
- `idx_restaurants_owner_archived_rating` (owner_id, archived, personal_rating) — 個人的評価ソート用
- `idx_restaurants_owner_archived_last_visited` (owner_id, archived, last_visited_at) — 最終訪問日ソート用
- `idx_restaurants_owner_archived_pinned` (owner_id, archived, pinned_at) — ピン留め一覧用
- `idx_restaurants_owner_deleted` (owner_id, deleted_at) — ゴミ箱用
- `idx_restaurants_normalized_url` (owner_id, normalized_url) — 重複判定用

### pin_types

色付きピンの種類（[ADR F-0001](../adr/follow-up/0001-pin-and-rule-scope.md)）。通常ピンは `restaurants.pinned_at` のままで、ここには入れない。

| カラム | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| id | TEXT | PK | UUID。条件にもこの ID を保存する |
| owner_id | TEXT | NOT NULL, FK | |
| name | TEXT | NOT NULL | 所有者内で一意 |
| color | TEXT | NOT NULL | `PIN_COLORS`（red/orange/yellow/green/blue/purple/black） |
| icon | TEXT | NOT NULL | 形（Ionicons 名、`src/ui/pinColors.ts`） |
| sort_order | INTEGER | NOT NULL | 表示順 |
| created_at | TEXT | NOT NULL | |

### restaurant_pins

店への色付きピンの付与。主キーは (restaurant_id, pin_type_id)、どちらの削除でも CASCADE。
`pinned_at`・`release_kind`・`expires_at` を持ち、`expires_at` 以降の行は消さずに未設定として読む。

### restaurant_photos

店舗の写真（1店に複数）。並びの先頭が表紙。変更は必ず `src/data/sqlite/photoRows.ts` の `writePhotos` を通し、
`restaurants.thumbnail_url` と食い違わせない。

| カラム | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| id | TEXT | PK | |
| restaurant_id | TEXT | NOT NULL, FK→restaurants（CASCADE） | |
| path | TEXT | NOT NULL | アプリ領域の相対パス。店ごとに一意 |
| sort_order | INTEGER | NOT NULL, 既定 0 | 0 が表紙 |
| focus_x / focus_y | REAL | NOT NULL, 既定 0.5 | 枠で切り抜くときの中心（0〜1）。画像そのものは切らない |

### tags

システム定義 + ユーザー定義の混在（open question への回答）。プリセットはシードで投入し、`is_system` で区別。

| カラム     | 型      | 制約                | 説明                                                                                          |
| ---------- | ------- | ------------------- | --------------------------------------------------------------------------------------------- |
| id         | TEXT    | PK                  | UUID                                                                                          |
| owner_id   | TEXT    | NOT NULL, FK        | 所有者（システムタグも owner にコピー or owner_id を特別値にする。MVP では owner ごとに複製） |
| name       | TEXT    | NOT NULL            | タグ名                                                                                        |
| category   | TEXT    | NOT NULL            | enum: `situation`/`atmosphere`/`feature`/`food`/`season`/`custom`                             |
| icon       | TEXT    | NULL可              | Ionicons のアイコン名（プリセット約20種から選択、`src/ui/tagIcons.ts`）。旧データは絵文字等の自由文字列（表示はテキストにフォールバック） |
| color      | TEXT    | NULL可              | 表示色（HEX、プリセットパレットから選択）                                                     |
| is_system  | INTEGER | NOT NULL, default 0 | プリセットか                                                                                  |
| created_at | TEXT    | NOT NULL            |                                                                                               |

制約: UNIQUE (owner_id, category, name)

`situation` の初期システムタグは `商談` / `デート` / `友人` / `家族` / `記念日` / `宴会` / `一人で`。各シーンには既定 `icon` / `color` を持たせる（再シードで既存行にも反映し、旧絵文字アイコンを移行する）。登録フォームで自由追加したタグは `custom` として保存する。

### genres

ジャンルマスタ。`restaurant_genres` の多対多で店舗に紐づく（1店舗に複数ジャンルを付けられる）。

| カラム     | 型      | 制約                | 説明                                                         |
| ---------- | ------- | ------------------- | ------------------------------------------------------------ |
| id         | TEXT    | PK                  | UUID                                                         |
| owner_id   | TEXT    | NOT NULL, FK        | 所有者                                                       |
| name       | TEXT    | NOT NULL            | ジャンル名                                                    |
| icon       | TEXT    | NULL可              | Ionicons のアイコン名（タグと同じプリセット、`src/ui/tagIcons.ts`） |
| color      | TEXT    | NULL可              | 表示色（HEX、プリセットパレットから選択）                    |
| is_system  | INTEGER | NOT NULL, default 0 | プリセットか                                                 |
| created_at | TEXT    | NOT NULL            |                                                              |

制約: UNIQUE (owner_id, name)

初期プリセットは `焼肉` / `焼鳥` / `ラーメン` / `カフェ` / `居酒屋`（各 icon/color 付き）。同名ジャンルをユーザーが先に作っていた場合、シードは上書きしない。登録フォームからタグと同様にアイコン/色を選んで自由追加できる。プリセットの再シードは初回起動時の一度きり（`user_settings.presets_seeded_at` 参照）で、以降ユーザーが削除・改名しても復活しない。

### areas

エリアマスタ。`genres` と同形で、地域名に汎用的なプリセットは持たない（ユーザーが自由に追加）。

| カラム     | 型      | 制約                | 説明                                       |
| ---------- | ------- | ------------------- | ------------------------------------------ |
| id         | TEXT    | PK                  | UUID                                       |
| owner_id   | TEXT    | NOT NULL, FK        | 所有者                                     |
| name       | TEXT    | NOT NULL            | エリア名                                   |
| icon       | TEXT    | NULL可              | Ionicons のアイコン名                      |
| color      | TEXT    | NULL可              | 表示色（HEX）                              |
| is_system  | INTEGER | NOT NULL, default 0 | プリセットか（現状プリセットなし。将来用） |
| created_at | TEXT    | NOT NULL            |                                            |

制約: UNIQUE (owner_id, name)

### restaurant_genres

多対多。

| カラム        | 型   | 制約                                          | 説明 |
| ------------- | ---- | --------------------------------------------- | ---- |
| restaurant_id | TEXT | NOT NULL, FK restaurants.id ON DELETE CASCADE |      |
| genre_id      | TEXT | NOT NULL, FK genres.id ON DELETE CASCADE      |      |

PK (restaurant_id, genre_id)。インデックス `idx_restaurant_genres_genre` (genre_id)。

### restaurant_areas

多対多。

| カラム        | 型   | 制約                                          | 説明 |
| ------------- | ---- | --------------------------------------------- | ---- |
| restaurant_id | TEXT | NOT NULL, FK restaurants.id ON DELETE CASCADE |      |
| area_id       | TEXT | NOT NULL, FK areas.id ON DELETE CASCADE       |      |

PK (restaurant_id, area_id)。インデックス `idx_restaurant_areas_area` (area_id)。

### lists

リスト（[lists](../specs/lists.md)、[ADR 0011](../adr/0011-lists-as-context.md)）。店の属性ではなく「いまどの文脈で決めているか」。
`restaurant_lists` の多対多で店舗に紐づく（1店舗が複数リストに入れる）。

| カラム     | 型      | 制約                     | 説明                              |
| ---------- | ------- | ------------------------ | --------------------------------- |
| id         | TEXT    | PK                       | UUID                              |
| owner_id   | TEXT    | NOT NULL, FK app_user.id | 所有者                            |
| name       | TEXT    | NOT NULL                 | リスト名                          |
| icon       | TEXT    | NULL可                   | Ionicons のアイコン名（ラベルと同じプリセット） |
| color      | TEXT    | NULL可                   | 表示色（HEX）                     |
| sort_order | INTEGER | NOT NULL, default 0      | 並び順（作成順に採番）            |
| rule       | TEXT    | NULL可                   | スマートリストの条件（版付き JSON、`src/domain/smartList.ts`）。NULL は手で店を入れる固定リスト |
| created_at | TEXT    | NOT NULL                 | 作成日時(UTC)                     |
| updated_at | TEXT    | NOT NULL                 | 更新日時(UTC)                     |

制約: UNIQUE (owner_id, name)。`rule` のあるリストは `restaurant_lists` に行を持たず、読むたびに条件で店を決める。
読めない条件や消えたラベルを指す条件は、対象を広げずに0件とする。

### restaurant_lists

多対多。リストを消すと所属だけが外れ、店は消えない。

| カラム        | 型   | 制約                                          | 説明             |
| ------------- | ---- | --------------------------------------------- | ---------------- |
| restaurant_id | TEXT | NOT NULL, FK restaurants.id ON DELETE CASCADE |                  |
| list_id       | TEXT | NOT NULL, FK lists.id ON DELETE CASCADE       |                  |
| added_at      | TEXT | NOT NULL                                      | 入れた日時(UTC)  |

PK (restaurant_id, list_id)。インデックス `idx_restaurant_lists_list` (list_id)。
候補抽出・一覧・検索は、`user_settings.active_list_id` があるとき `restaurant_lists` との EXISTS で絞る
（`SqliteRestaurantRepository` の 1 か所。書き出しは `ignoreActiveList` で全件）。

### restaurant_tags

多対多。

| カラム        | 型   | 制約                                          | 説明 |
| ------------- | ---- | --------------------------------------------- | ---- |
| restaurant_id | TEXT | NOT NULL, FK restaurants.id ON DELETE CASCADE |      |
| tag_id        | TEXT | NOT NULL, FK tags.id ON DELETE CASCADE        |      |

PK (restaurant_id, tag_id)。インデックス `idx_restaurant_tags_tag` (tag_id)、`idx_restaurant_tags_tag_restaurant` (tag_id, restaurant_id)。

### visits

訪問記録（[visit model](../domain-models/visit.md)）。1 店舗に複数訪問。

| カラム              | 型      | 制約                                               | 説明                                                                            |
| ------------------- | ------- | -------------------------------------------------- | ------------------------------------------------------------------------------- |
| id                  | TEXT    | PK                                                 | UUID                                                                            |
| owner_id            | TEXT    | NOT NULL, FK                                       |                                                                                 |
| restaurant_id       | TEXT    | NOT NULL, FK restaurants.id ON DELETE CASCADE      |                                                                                 |
| decision_session_id | TEXT    | NULL可, FK decision_sessions.id ON DELETE SET NULL | この訪問につながった決定セッション（記録うながし・決定→訪問の転換計測用）       |
| visited_at          | TEXT    | NOT NULL                                           | 訪問日時(UTC)                                                                   |
| rating              | INTEGER | NULL可                                             | 1..5                                                                            |
| memo                | TEXT    | NULL可                                             |                                                                                 |
| companion           | TEXT    | NULL可                                             | 同行者（複数は区切り文字で連結。UI はチップ表示）                               |
| revisit             | TEXT    | NULL可                                             | enum: `yes`(また行きたい)/`meh`(うーん)/`no`(もういい)。記録画面の3値セグメント |
| photo_uri           | TEXT    | NULL可                                             | ユーザー撮影/添付写真のローカル URI（思い出カードのヒーロー画像）               |
| released_pins | TEXT | NULL可 | この記録で外れた「訪問したら」のピン（JSON）。直後の取り消しで戻すための控え |
| deleted_at / deletion_id / restore_until | TEXT | NULL可 | ゴミ箱。意味は `restaurants` と同じ |
| created_at          | TEXT    | NOT NULL                                           |                                                                                 |

インデックス `idx_visits_owner_deleted` (owner_id, deleted_at)、`idx_visits_restaurant` (restaurant_id)、`idx_visits_session` (decision_session_id)。

- `revisit = 'no'`（もういい）は店舗のアーカイブ提案のトリガにできる（[home-and-decision-ux](../specs/home-and-decision-ux.md) 記録タブ）。実際の `archived` 更新は別操作。
- 写真は MVP では 1 訪問 1 枚（`photo_uri`）。複数枚は将来 `visit_photos` テーブルへ切り出す（下記「未決事項」）。

### saved_searches

探すタブの検索履歴とお気に入り条件セット（[search-tab](../specs/search-tab.md)、[ADR 0007](../adr/0007-search-tab.md)）。
決定モード共通フォームの条件履歴/お気に入り条件も同じテーブルに保存し、`criteria_key` に
`decision:` 接頭辞を付けて検索条件と分離する。

| カラム       | 型   | 制約         | 説明                                                                           |
| ------------ | ---- | ------------ | ------------------------------------------------------------------------------ |
| id           | TEXT | PK           | UUID                                                                           |
| owner_id     | TEXT | NOT NULL, FK |                                                                                |
| kind         | TEXT | NOT NULL     | enum: `history`（検索履歴）/ `favorite`（お気に入り条件セット）                |
| name         | TEXT | NULL可       | お気に入りの表示名（`favorite` のみ）                                          |
| criteria     | TEXT | NOT NULL     | 正準化済み条件の JSON（検索は `normalizeCriteria`、決定条件は `normalizeCandidateFilter`） |
| criteria_key | TEXT | NOT NULL     | 履歴の重複判定用の正準キー（決定条件は `decision:` + 正準化 JSON 文字列）          |
| created_at   | TEXT | NOT NULL     |                                                                                |
| updated_at   | TEXT | NOT NULL     | 履歴は同一条件の再検索で更新し、新しい順の並びを保つ                           |

インデックス `idx_saved_searches_owner_kind` (owner_id, kind)。履歴は上限 10 件で古い順に削除する。

### view_history

店舗の閲覧履歴。店舗詳細/プレビューを開いたときに記録し、「最近見た店」からの決定導線に使う。

| カラム        | 型   | 制約                                          | 説明           |
| ------------- | ---- | --------------------------------------------- | -------------- |
| id            | TEXT | PK                                            | UUID           |
| owner_id      | TEXT | NOT NULL, FK                                  |                |
| restaurant_id | TEXT | NOT NULL, FK restaurants.id ON DELETE CASCADE |                |
| viewed_at     | TEXT | NOT NULL                                      | 最終閲覧日時(UTC) |

ユニークインデックス `uq_view_history_owner_restaurant` (owner_id, restaurant_id)、
インデックス `idx_view_history_owner_viewed` (owner_id, viewed_at)。

- 同じ店の再閲覧は行を増やさず `viewed_at` の更新に集約する（1 店舗 = 最大 1 行）。
- 上限 100 件。超過分は古い順に自動削除。UI から 1 件削除・全削除ができる（店舗自体には影響しない）。

### import_batches

CSV 一括取り込みの単位（[csv-import](../specs/csv-import.md)）。Undo（取り込み取り消し）の境界。MVP 直後の初期拡張で追加。

| カラム        | 型      | 制約                | 説明                                  |
| ------------- | ------- | ------------------- | ------------------------------------- |
| id            | TEXT    | PK                  | UUID                                  |
| owner_id      | TEXT    | NOT NULL, FK        |                                       |
| source_label  | TEXT    | NULL可              | 取り込み元種別（例 `google_takeout`） |
| file_name     | TEXT    | NULL可              | 取り込んだファイル名                  |
| created_count | INTEGER | NOT NULL, default 0 | 新規作成件数                          |
| skipped_count | INTEGER | NOT NULL, default 0 | 重複等スキップ件数                    |
| draft_count | INTEGER | NOT NULL, default 0 | 取り込んだ下書きの件数 |
| created_at    | TEXT    | NOT NULL            |                                       |

インデックス `idx_import_batches_owner` (owner_id)。Undo は `restaurants.import_batch_id = ?` の新規行を削除。

### drafts

とりあえず保存した下書き（[drafts](../specs/drafts.md)、[ADR 0014](../adr/0014-drafts.md)）。店を特定する前の情報で、店舗には数えない。

| カラム | 型 | 制約 | 説明 |
| --- | --- | --- | --- |
| id | TEXT | PK | 再取り込みの照合にも使う |
| owner_id | TEXT | NOT NULL, FK app_user.id | 所有者 |
| memo | TEXT | NULL可 | メモ本文 |
| image_path | TEXT | NULL可 | 端末内の相対パス `images/<file>` |
| urls | TEXT | NULL可 | 入力順の URL（JSON 配列、原文のまま） |
| source_type | TEXT | NOT NULL | 入力元 |
| list_id | TEXT | NULL可 | 保存時に選んでいたリスト（候補）。削除を登録時に知らせるため FK は張らない |
| form_data | TEXT | NULL可 | 入力途中のフォーム（版付き JSON、`DraftForm`）。メモ・画像・URL は重ねて持たない |
| import_batch_id | TEXT | NULL可, FK（SET NULL） | 取り込みの取り消し用 |
| created_at / updated_at | TEXT | NOT NULL | 初回保存・最終編集。`updated_at` は古い画面からの上書き検出にも使う |

索引: `idx_drafts_owner_created` (owner_id, created_at)

### decision_sessions

決定セッション（[decision-session model](../domain-models/decision-session.md)、[ADR 0005](../adr/0005-decision-engine-scope.md)）。

| カラム                     | 型      | 制約                      | 説明                                                                                                                                                                                                                                |
| -------------------------- | ------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                         | TEXT    | PK                        | UUID                                                                                                                                                                                                                                |
| owner_id                   | TEXT    | NOT NULL, FK              |                                                                                                                                                                                                                                     |
| mode                       | TEXT    | NOT NULL                  | enum: `gacha`/`swipe`/`roulette`/`vote`/`ranking`/`draft`/`tournament`。MVP: gacha/swipe/roulette + 単一端末回し決めの vote/ranking。draft/tournament（真の複数端末同期）は将来（[ADR 0005](../adr/0005-decision-engine-scope.md)） |
| status                     | TEXT    | NOT NULL                  | enum: `active`/`completed`/`cancelled`                                                                                                                                                                                              |
| filters                    | TEXT    | NULL可                    | 適用フィルタ(JSON: area/genre/people/scene/budget/tags)                                                                                                                                                                             |
| participant_count          | INTEGER | NULL可                    | 「みんなで」回し決めの参加人数（vote/ranking。単独モードは NULL）                                                                                                                                                                   |
| decided_restaurant_id      | TEXT    | NULL可, FK restaurants.id | 決定した店                                                                                                                                                                                                                          |
| record_prompt_dismissed_at | TEXT    | NULL可                    | 記録うながしバナーを閉じた/記録した日時。未記録検出から外す（[home-and-decision-ux](../specs/home-and-decision-ux.md) 記録うながし）                                                                                                |
| created_at                 | TEXT    | NOT NULL                  |                                                                                                                                                                                                                                     |
| completed_at               | TEXT    | NULL可                    |                                                                                                                                                                                                                                     |
| origin | TEXT | NULL可 | 決めた入口（今日の一店・詳細など）。NULL は決定モードか、導入前で不明 |
| draw_method | TEXT | NULL可 | 抽選の選び方（`DRAW_METHODS`）。導入前の行は推定せず NULL |
| draw_count | INTEGER | NULL可 | 引いた件数 |
| replaces_session_id | TEXT | NULL可 | 満席などで決め直したとき、差し替えた元の決定 |
| undone_at | TEXT | NULL可 | 取り消した日時。行は残し、履歴で「取り消した決定」と示す |
| previous_suggested_at | TEXT | NULL可 | 決定前の `last_suggested_at`。取り消しで元に戻すための控え |

インデックス `idx_sessions_owner_status` (owner_id, status)、`idx_sessions_owner_completed` (owner_id, completed_at)。

- **記録うながし**の検出: `status = completed` かつ `decided_restaurant_id` 有り かつ `record_prompt_dismissed_at` が NULL かつ当該セッションを参照する `visits` が無いもの。`visits.decision_session_id` で結ぶ。
- `decided_restaurant_id` の FK は ON DELETE 指定なし（NO ACTION）。店舗の物理削除時は Repository の `delete` が先に参照を NULL へ外す（セッション自体は決定履歴として残す）。
- 回し決め（vote/ranking）は単一端末・同期不要のため MVP 対象。参加者個人の識別子は持たず、集計のみ保持する（[decision-session model](../domain-models/decision-session.md)）。

### decision_candidates

セッション内の候補とスワイプ結果。

| カラム        | 型      | 制約                                                | 説明                                                                                                                                  |
| ------------- | ------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| id            | TEXT    | PK                                                  | UUID                                                                                                                                  |
| session_id    | TEXT    | NOT NULL, FK decision_sessions.id ON DELETE CASCADE |                                                                                                                                       |
| restaurant_id | TEXT    | NOT NULL, FK restaurants.id ON DELETE CASCADE       |                                                                                                                                       |
| score         | INTEGER | NULL可                                              | 「今行くべき」スコア（[scoring](../specs/scoring.md)）。gacha 抽選重み・swipe 初期並び用                                              |
| rank          | INTEGER | NULL可                                              | 最終順位（結果表示用）                                                                                                                |
| swipe_result  | TEXT    | NULL可                                              | enum: `kept`/`rejected`/`pending`（swipe モード用）                                                                                   |
| tally         | INTEGER | NOT NULL, default 0                                 | みんなで回し決めの集計値。vote は得票数、ranking は全員ぶんの加点合計（上位 3 件に 3/2/1 等）。[decide-flow](../specs/decide-flow.md) |

インデックス `idx_candidates_session` (session_id)。

## 店舗データ

[../domain-models/restaurant.md](../domain-models/restaurant.md) を参照してください。

## 決定データ

[../domain-models/decision-session.md](../domain-models/decision-session.md) を参照してください。

## 画像パス

- `restaurant_photos.path`・`restaurants.thumbnail_url`・`visits.photo_uri`・`drafts.image_path` のうちアプリ領域（`documentDirectory/images/`）の画像は、
  相対パス `images/<file>` で保存する。読み出し時（`mappers.ts` 等）に現在の `documentDirectory` を前に付ける
  （`src/data/sqlite/imagePath.ts`）。iOS は再インストール・復元でアプリ領域の絶対パスが変わるため。
- アプリ領域外の URI（リモート URL 等）はそのまま保存する。
- 詳細は [../architecture/data-backup.md](../architecture/data-backup.md)。

## 未決事項

- 最寄駅からの所要（モックの「徒歩6分」）を別カラムにするか、`nearest_station` 文字列に内包するか（[home-and-decision-ux](../specs/home-and-decision-ux.md) 未決事項）。MVP は座標を持たないため計算ではなく保存時の静的値。当面は `nearest_station` に内包し、別カラム化は需要を見て判断。
- 1 訪問あたりの写真を複数枚にするか（現状 `visits.photo_uri` 1 枚。将来 `visit_photos` テーブル）。
- ranking（順位制）の加点配分（候補数可変。上位 3 件に 3/2/1 が有力だが未確定）と vote 同票時の決着（[decide-flow](../specs/decide-flow.md)）。
- `genres`（マスタ + 多対多）と `food` カテゴリのタグの関係。両者は別物として併存させる（ジャンルは `genres` マスタで管理し、タグの `food` カテゴリとは統合しない）。

## 削除規則

- 店舗・訪問の削除は、ゴミ箱へ移す論理削除（`TrashRepository`）。ゴミ箱での「完全に削除」だけが物理削除で、CASCADE で関連行も消える。
- `restore_until` を過ぎても自動では消さない（`src/config/trash.ts` の `TRASH_AUTO_PURGE_ENABLED=false`）。
- 店舗の統合（[save-and-browse](../specs/save-and-browse.md) A3）は `RestaurantMergeRepository.absorb` で行う。
  `restaurants` を参照する表は多くが CASCADE なので、先に行を消すと訪問と写真を失う。必ず全参照を付け替え、
  残っていないことを確かめてから行だけを消す。`restaurants` を参照する表を足したら `absorb` にも加える。
- 画像ファイルは行の削除と同時には消さない。設定の「使っていない画像の整理」で、店舗・訪問・下書きのどれからも
  参照されないものだけを消す。画像の列を足したら `ImageReferenceRepository.listAll` にも加える。
- アーカイブ済み店舗は決定セッションの候補抽出から除外する（open question への回答）。
- ジャンル/エリア/タグのマスタ削除は `restaurant_genres`/`restaurant_areas`/`restaurant_tags` の関連行を CASCADE で外す（店舗自体は削除されず、当該ラベルが外れるのみ）。設定→「ラベルの整理」からの削除操作は、使用店舗数を示した確認ダイアログを必須とする。

## マイグレーション

- Drizzle のマイグレーションファイルで管理。スキーマ変更は必ずマイグレーションを追加。
- 移行に失敗したときは DB を初期化せず、復旧画面（`src/ui/RecoveryScreen.tsx`）で再試行と救出用の書き出しを案内する。
- アプリ起動時に未適用マイグレーションを実行し、初回はプリセットタグと `user_settings` 既定行をシードする。

## Open Questions（解消済み）

- ~~ソースメタデータは構造化 / JSON / 両方か~~ → **両方**（構造化カラム + `raw_metadata`）。
- ~~タグはユーザー定義 / システム定義 / 混在か~~ → **混在**（`is_system`）。
- ~~アーカイブ済み候補は決定セッションへどう影響するか~~ → **候補抽出から除外**。
- ~~「また行きたい」は 2 値か~~ → **3 値**（`revisit` enum `yes`/`meh`/`no`。記録画面の3セグメント）。
- ~~訪問の写真をどこに持つか~~ → **`visits.photo_uri`**（MVP 1 枚、複数枚は将来）。
- ~~通知/アプリ設定の永続化先~~ → **`user_settings` テーブル**（owner 1:1）。
- ~~決定と訪問の紐付け~~ → **`visits.decision_session_id`**（記録うながし検出・転換計測）。
- ~~みんなで（投票/順位）の扱い~~ → **単一端末回し決めとして MVP 対象**。`mode` に `vote`/`ranking`、集計は `decision_candidates.tally`、人数は `decision_sessions.participant_count`（[ADR 0005](../adr/0005-decision-engine-scope.md) 改訂）。
