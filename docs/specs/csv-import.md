# CSV インポート (CSV Import)

> 下書きの往復は [あとで整理 D4](drafts.md) に従う。

関連: [save-flow](save-flow.md) / [ADR 0004](../adr/0004-metadata-extraction-strategy.md) / [repository-contract](../api/api-design.md) / [database/schema.md](../database/schema.md)。

## 実装状況

設定→「取り込み・書き出し」（`src/app/data-io.tsx`）に**取り込み入口を2種類**用意し、実装済み。

1. **バックアップから復元**: CSV でもフルバックアップでも、選んだファイルを自動判別して復元する
   （`isBundleText`/`looksLikeBackup`）。
   - 軽量CSV（`importBackup`）: 書き出しCSV（全20列）から評価・殿堂入り・訪問済み/回数・最終訪問日・
     店舗メモ・URL群・ジャンル/エリア/タグ/リスト（名前で解決、無ければ作成）まで復元。
     リスト導入前の書き出し（`lists` 列なし）もそのまま読める。
     画像は含まない（テキスト情報のみ）。
   - フルバックアップ（`importFullBackup`）: 画像を base64 同梱した JSON バンドル
     （`src/services/backup/`）から、上記に加えて**登録画像・訪問記録（写真含む）**まで復元。
   - いずれも非破壊の追加（端末に既にある店と URL、無ければ店名で照合し、一致したらスキップ。重複店の訪問は足さない）。
     同じ URL・同じ店名の店がファイル内に複数あっても、「別のお店として保存」した別々の店なので全部戻す。
2. **Google Takeoutから追加**（`importBatch`）: Title/URL/Note のみを自動推定して取り込む軽量版
   （評価・タグは付かない旨を画面に明記）。「すべて」以外のリストを選んでいる間は、新しく取り込んだ店を
   そのリストへ入れ、結果に「『京都旅行』に追加しました」と出す（[lists](lists.md)）。バックアップからの
   復元は書き出し時の所属を戻すだけで、いまのリストには入れない。
   Google Takeout から書き出した本人の保存リストを、端末内の個人用データとして取り込む。取り込み時に Google Maps へアクセスしたり、店舗情報を自動取得・補完したりはしない。

**書き出し**は2種類（`src/app/data-io.tsx`）。データの持ち出し（所有権）は無料で担保し、
画像込みの書き出しのみ Pro とし、どちらの形式からの復元も無料とする（[pro-features](pro-features.md) 原則5）。
- 軽量CSV（`exportRestaurantsToCsv`、**無料**）: テキスト情報のみ。画像は含まない。
- フルバックアップ（`exportFullBackup`、**Pro**）: 画像も base64 で同梱（ファイルは大きくなる）。

**下書き・追加項目**: どちらの形式も「あとで整理」の下書き、電話番号・営業状況・ピン留めを往復させる。
CSV は `row_type` / `draft_data` 列で下書き行を区別し、写真だけの下書きは含められないため書き出す前に件数を知らせる。
バンドルは version 2 で `drafts` と `missingImages` を足した。旧 CSV・version 1 はそのまま読める。同じ ID で内容の違う下書きは
端末側を残し、件数を報告する。CSV の `=` などで始まる値は表計算ソフトで式として動かないよう無害化し、復元時に戻す。

**最終書き出し日時**（U9）: 形式ごとに、ファイルを作れた日時と共有画面を開いた日時を分けて控える。保存先に届いたかは
確かめられないので、画面でもそう案内する。

**取り込みの取り消し**: 取り込んだ店をほかの店と統合した場合、その店は取り込みから切り離し、取り消しても消えないようにする。

**画像の扱い**: 画像は登録画像・訪問写真とも端末内のローカルファイル（外部サイトのサムネイル画像 URL は
取得・保存しない、[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。選んだ/撮った
画像は `src/services/media/persistImage.ts` で端末の永続領域へコピーしてから保存する（キャッシュ削除
対策＋バックアップの前提）。CSV は画像を運べないため、画像を戻すにはフルバックアップを使う。
選んだ入口に合わない形式はエラーダイアログで案内し取り込まない。列の手動再割当・ラベルのアイコン/色の
復元は将来。

## 位置づけ / スコープ

**MVP 直後の初期拡張。** 単体の保存・決定体験（MVP）が成立した後に追加する。

本プロダクトの核心は「散らばった"行きたい"を集約する」こと（[product-overview](../domain/product-overview.md) §1）。CSV インポートは、完全な API 連携（後回し機能）より遥かに軽量に、既存資産を一括で取り込む手段である。初期候補ゼロ問題（空っぽのアプリ）を一気に解消する効果も大きい。

初期対応フォーマット: **Google Takeout の「保存済みリスト」CSV**。
将来拡張: マイマップ由来 CSV / 汎用 CSV（列マッピング）。設計は列マッピングを前提にして拡張可能にしておく。

## Goal

ユーザーが既に Google マップ等に貯めた「行きたい場所」を、CSV ファイルから一括で候補として取り込む。

## Non-Goals

- Google アカウント直接連携 / API 取り込み（後回し、[product-overview](../domain/product-overview.md) §5）。
- 取り込み時の完全なメタデータ補完（外部サイトの自動取得は行わない）。
- 双方向同期。CSV は一方向の取り込みのみ。

## 入力フォーマット

Google Takeout 保存リスト CSV は概ね次の列を持つ（順序・有無は変動しうる）:

| 列 | 例 | マッピング先 |
|---|---|---|
| Title | 〇〇食堂 | `name` |
| URL | https://www.google.com/maps/... | `source_url` |
| Note | 友達おすすめ | `raw_metadata.note`（詳細で表示） |
| Comment / Tags 等 | （あれば） | `raw_metadata` に保全 |

- 文字コード: UTF-8（BOM 付き許容）。BOM を除去して解析。
- 引用フィールド（カンマ・改行を含む値）に対応する正しい CSV パーサを使う（[implementation-patterns](../patterns/implementation-patterns.md)）。
- 必須とみなす列: **Title または URL のどちらか**。両方空の行はスキップ。

## UX Flow

```text
設定 or 保存一覧 → 「CSVから取り込む」
  → ファイル選択 (expo-document-picker)
  → 解析 & 列の自動推定（Title/URL/Note）
  → プレビュー（先頭数件 + 取込件数 / 重複件数 / スキップ件数）
      └─ 列マッピングを手動修正可能
  → [取り込む]
  → 進捗表示（チャンク処理）
  → 完了サマリ（新規 N 件 / 重複スキップ M 件 / 失敗 K 件）
      └─ [この取り込みを取り消す]（Undo）
```

## Functional Requirements

### 取り込み処理

1. 各行を `Restaurant` 候補に変換。
   - `name` = Title（無ければ URL のホスト/暫定名、[save-flow](save-flow.md)）。
   - `source_url` = URL。`normalized_url` を生成（[save-flow](save-flow.md) の正規化規則を共有）。
   - `source_type` = URL ホストから判定（Google マップ URL → `googlemap`、他 → `web`、URL 無し → `manual`）。
   - `desire_level` = 既定 3。
   - `Note` 等は `raw_metadata`(JSON) に保全。
   - 取り込み元を識別する `import_batch_id` を付与（Undo 用）。
2. **重複判定**: 既存 `(owner_id, normalized_url)` と一致、またはファイル内重複はスキップ（カウントのみ）。URL 無し行は Title 完全一致で簡易重複判定。バックアップからの復元ではファイル内重複を見ない（上記1）。
3. **一括 INSERT**: チャンク（例 100 行）単位でトランザクション処理し、進捗を更新。
4. **外部メタデータ補完は行わない**: 大量行の取り込み中・取り込み後とも、URL 先の HTML / OGP / メタタグ / 画像 / 本文は自動取得しない（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。

### Undo（取り消し）

- 取り込み直後のサマリから、その `import_batch_id` で**新規作成された行のみ**を削除（既存だった重複は触らない）。
- バッチ情報は [schema](../database/schema.md) `import_batches` に記録。

## Data Requirements

[database/schema.md](../database/schema.md):

- `restaurants.import_batch_id`（NULL 可, FK）を追加。
- `import_batches` テーブルを追加（id / owner_id / source_label / file_name / created_count / skipped_count / created_at）。

## Edge Cases

- **列が想定と違う / ヘッダ無し** → 列マッピング UI でユーザーが手動割当。自動推定失敗でも取り込めるようにする。
- **巨大ファイル** → ファイルサイズ上限（例 5MB）と行数上限を設け、チャンク処理。超過時は警告。
- **不正文字コード / 壊れた行** → 行単位でスキップしカウント、全体は失敗させない。
- **全行重複** → 「新規 0 件」を明示。
- **オフライン** → ファイル解析と INSERT は成功。
- **危険 URL（非 http(s) / プライベート IP）** → URL は文字列として保存できるが、外部遷移時は [security](../standards/security.md) の許可スキームだけを開く。

## Security

- インポート URL も自動 fetch しない。外部遷移時のみ [security](../standards/security.md) の制約を適用。
- ファイルはローカル処理のみ。外部送信しない。

## Open Questions

- Note を `raw_metadata` 止まりにするか、専用の表示欄（restaurant の説明）を設けるか。MVP拡張時は raw_metadata で開始。
- マイマップ CSV の実列構成は入手サンプルで確定（汎用マッピングで吸収予定）。
