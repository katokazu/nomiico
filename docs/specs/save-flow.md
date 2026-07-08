# 保存フロー (Save Flow)

関連: [ADR 0004](../adr/0004-metadata-extraction-strategy.md) / [ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md) / [user-flows](user-flows.md) / [repository-contract](../api/api-design.md)。

## Goal

連携元 URL を最小操作で候補として保存する。保存は体感 3 秒以内に完了し、外部サイトからの自動メタデータ取得には依存しない。

## Non-Goals

- 完全なメタデータ自動取得。
- 保存時点での詳細入力（ジャンル/エリア/タグの必須化）。

## User Stories

- 外部アプリで見つけた店を共有シートからこのアプリに送るだけで保存できる。
- URL が無い店も、店名だけで手動保存できる。
- 後から気が向いたときに詳細を埋められる。

## エントリポイント

1. **共有シート**: `expo-share-intent` で URL / テキストを受信（[ADR 0001](../adr/0001-platform-expo-react-native.md)）。
2. **カメラ撮影から登録**: アプリ内の登録入口からカメラを起動し、撮影した画像を `thumbnail_url` として登録フォームへ渡す。
3. **保存済み画像から登録**: 端末内の画像を選択し、画像を `thumbnail_url` として登録フォームへ渡す。
4. **シンプルな新規追加**: アプリ内の登録入口から店名（必須）+ 任意 URL のフォームを開く。
5. **テキスト内 URL**: LINE 等から共有された本文に URL が含まれる場合、本文から URL を抽出。

画像から開始する登録は、フォーム保存時に `source_type = screenshot` として作成する。画像を選んだだけでは店舗レコードを作らず、途中離脱で空の候補が残らないようにする。

アプリ内 WebView で外部サイトを検索・閲覧し、そのページから登録する導線は持たない。外部サイトは店舗データ取得元にせず、共有シートや手入力で渡された URL だけをユーザー自身のメモとして保存する。

## UX Flow（共有シート）

```text
共有受信
  → URL 正規化 & source_type 判定
  → 重複チェック
      ├─ 既存あり → 「すでに保存済み」表示 + 既存詳細へ（行きたい度だけ上げ直せる）
      └─ 新規     → 即 INSERT（暫定 name）→ 保存完了画面を即表示
  → 保存完了画面（行きたい度のみ任意調整）
```

保存完了画面（[product-overview](../domain/product-overview.md) §6）:

```text
保存しました
tabelog.com の店    ← 必要なら後から店名を編集
行きたい度 ★★★★☆   ← 既定 3、その場で変更可
[保存]
```

## Functional Requirements

### URL 正規化（重複判定キー）

- スキームを小文字化、`http`→`https` を正規化。
- トラッキングクエリ（`utm_*`, `fbclid`, `igshid` 等）を除去。
- 末尾スラッシュ・フラグメントを除去。
- `normalized_url` として保存し、`(owner_id, normalized_url)` で重複判定。

### source_type 判定（ホスト名ベース）

| ホスト含む                                  | source_type |
| ------------------------------------------- | ----------- |
| instagram.com                               | instagram   |
| google.*/maps, maps.app.goo.gl, goo.gl/maps | googlemap   |
| tabelog.com                                 | tabelog     |
| line.me, lin.ee                             | line        |
| 上記以外の http(s)                          | web         |
| URL なし手動                                | manual      |
| 画像のみ共有                                | screenshot  |

### 暫定名

- URL あり: ホスト名 or パス末尾から暫定表示名（例 "tabelog.com の店"）。
- URL なし: ユーザー入力名（手動は名前必須）。

### 外部メタデータ取得

- URL 先の HTML、OGP、メタタグ、画像、本文は自動取得しない（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- 店名、住所、ジャンル、エリア、タグ、メモ、写真はユーザー入力またはユーザーが撮影・選択したローカル画像で補う。
- `source_url` は出典リンクとして保持し、必要なときだけ外部ブラウザ / 外部アプリで開く。

### 外部サイトで見つけた店の保存

- 外部サービス側でユーザーが共有操作を行い、このアプリが URL を受け取る。
- または、ユーザーが URL 欄へ手入力・貼り付けする。
- アプリ内で Google Maps や食べログの検索結果を表示する補助 UI は作らない。

### Instagram の扱い

- 投稿 URL は保存できるが、サムネイルや投稿情報は自動取得しない。店名は手動前提（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- 「店名を入れる」導線を保存完了画面に軽く出す（任意・スキップ可）。

## Data Requirements

- 必須: `source_type`、`name`(暫定可)、`desire_level`(既定 3)、`created_at`。
- 任意: `source_url`/`normalized_url`/`thumbnail_url`/`genre`/`area`/`address`/シーンタグ/自由タグ 等。
- [schema](../database/schema.md) `restaurants` に対応。

### シーン

登録フォームでは `situation` カテゴリのタグを複数選択できる。初期システムタグは次の 7 件:

- 商談
- デート
- 友人
- 家族
- 記念日
- 宴会
- 一人で

各シーンには既定アイコンを設定する。登録時のチップにはアイコンと名前を表示する。

### 自由タグ

登録フォームでは、既存タグから複数選択できる。さらに任意のタグ名と任意アイコンを入力して `custom` タグとして追加し、そのまま登録中の店舗に紐付けられる。タグ名のみ必須で、アイコンは空でもよい。

## Edge Cases

- **URL先の情報が取れない** → 自動取得しないため正常系。暫定名のまま保存成立。
- **重複 URL** → 新規作成せず既存へ誘導。行きたい度の再設定のみ許可。
- **不正/危険 URL**（非 http(s)、プライベート IP、巨大レスポンス） → fetch せず URL のみ保存。
- **URL なし手動で名前空** → バリデーションエラー（名前必須）。
- **カメラ/写真権限が拒否** → 店舗を作らず、端末設定から許可するよう案内する。
- **画像選択をキャンセル** → 店舗を作らず登録入口へ戻る。
- **複数 URL を含むテキスト** → 最初の有効 URL を採用、残りは無視（将来複数候補化）。
- **オフライン保存** → URL が手元にあれば INSERT は成功。外部メタデータのリトライは行わない。

## Open Questions

- 画像（スクショ）共有時の OCR は将来。MVP はサムネイル保存と手動名入力のみ。
- 共有テキスト内に複数 URL がある場合、将来複数候補として扱うか。
