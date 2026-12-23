# API設計案

## 状況

API実装はまだありません。

## 候補リソース

- 店舗（Restaurants）
- タグ（Tags）
- 訪問（Visits）
- 決定セッション（Decision sessions）
- 決定候補（Decision candidates）
- ユーザー設定（User settings）

## 設計原則

- 保存は部分的なデータでも許容する。
- 決定系エンドポイントは、すぐに役立つ候補を返す。
- APIでは、ユーザー自身の保存レコードと外部の店舗データを区別する。

## 未決事項

- REST、RPC、GraphQL、またはフレームワークネイティブのアクションのどれにするか。
- メタデータ抽出は同期処理にするか非同期処理にするか。
- MVPの決定スコアリングはサーバー側とクライアント側のどちらで行うか。

# Repository / Data-Access Contract

MVP はサーバーを持たない（[ADR 0002](../adr/0002-local-first-with-sync-seam.md)）。したがって「API」は HTTP エンドポイントではなく、アプリ内の **Repository インターフェース**である。これがアプリ層と永続化層の唯一の境界であり、将来リモート（Supabase）を差し込む同期シームでもある。

将来 HTTP API を導入する場合も、このインターフェースのメソッド群がそのまま endpoint 設計の土台になる。

## 原則

- 保存は部分データを許容する（メタデータ欠損で失敗しない）。
- 決定系メソッドは即座に有用な候補を返す。
- すべてのメソッドは `owner_id` スコープ内で動作する（呼び出し側は現在の owner を暗黙に持つ）。
- 戻り値は Promise。実装は同期 SQLite でもインターフェースは非同期に統一（将来のリモート実装と一致させる）。
- 型はドメインモデル（[domain-models](../domain-models/INDEX.md)）に対応。

## 型（概略）

```ts
type SourceType = "instagram" | "googlemap" | "tabelog" | "line" | "web" | "screenshot" | "manual";

// MVP: gacha/swipe/roulette + 単一端末回し決め vote/ranking。draft/tournament は将来
type DecisionMode = "gacha" | "swipe" | "roulette" | "vote" | "ranking" | "draft" | "tournament";
type SessionStatus = "active" | "completed" | "cancelled";
type SwipeResult = "kept" | "rejected" | "pending";
type Revisit = "yes" | "meh" | "no"; // また行きたい / うーん / もういい
type NotifPermission = "unasked" | "granted" | "denied" | "deferred";
type TagCategory = "situation" | "atmosphere" | "feature" | "food" | "season" | "custom";

interface Tag {
  id: string;
  name: string;
  category: TagCategory;
  icon?: string;
  isSystem: boolean;
}

interface Restaurant {
  id: string;
  name: string;
  sourceUrl?: string;
  sourceType: SourceType;
  thumbnailUrl?: string;
  genre?: string;
  area?: string;
  nearestStation?: string;
  address?: string;
  priceRange?: string;
  desireLevel: number; // 1..5
  visited: boolean;
  visitCount: number;
  archived: boolean;
  tags: Tag[];
  createdAt: string; // UTC ISO8601
  updatedAt: string;
  lastSuggestedAt?: string;
  lastVisitedAt?: string;
}

interface SaveRestaurantInput {
  name?: string;
  sourceUrl?: string;
  sourceType: SourceType;
  thumbnailUrl?: string; // カメラ/画像起点の登録ではローカル画像URI
  desireLevel?: number; // 既定 3
}

interface CandidateFilter {
  area?: string;
  genre?: string;
  people?: number;
  scene?: string;
  budgetMax?: number;
  tagIds?: string[];
  excludeVisited?: boolean; // 訪問済みを除く。visitedOnlyとは排他
  visitedOnly?: boolean; // 訪問済みのみ。excludeVisitedとは排他
  hallOfFame?: boolean; // 殿堂入りのみ
}

interface RestaurantSearchCriteria {
  nameQuery?: string;
  area?: string;
  genre?: string;
  budgetMax?: number;
  tagIds?: string[];
  excludeVisited?: boolean; // 訪問済みを除く。visitedOnlyとは排他
  visitedOnly?: boolean; // 訪問済みのみ。excludeVisitedとは排他
  hallOfFameOnly?: boolean;
}

interface Visit {
  id: string;
  restaurantId: string;
  decisionSessionId?: string; // 決定セッションから記録した場合
  visitedAt: string; // UTC ISO8601
  rating?: number; // 1..5
  memo?: string;
  companion?: string;
  revisit?: Revisit;
  photoUri?: string; // ローカル写真 URI（MVP 1 枚）
  createdAt: string;
}

interface UserSettings {
  notificationsEnabled: boolean;
  notifyTimes?: string[]; // 例 ["11:00","17:00"]
  notifyMaxPerDay: number; // 既定 1
  resurfaceAfterDays: number; // 既定 90
  notifPermissionStatus: NotifPermission;
}
```

## RestaurantRepository

| メソッド                                                         | 用途                                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| `create(input: SaveRestaurantInput): Promise<Restaurant>`        | 保存（部分データ可、重複は呼出側が事前判定 or 返り値で通知） |
| `findById(id): Promise<Restaurant \| null>`                      | 詳細取得                                                     |
| `findByNormalizedUrl(url): Promise<Restaurant \| null>`          | 重複判定                                                     |
| `list(query: ListQuery): Promise<Restaurant[]>`                  | 一覧（フィルタ/並び替え/ページング）                         |
| `update(id, patch): Promise<Restaurant>`                         | 部分更新（手動補完・行きたい度変更等）                       |
| `setArchived(id, archived): Promise<void>`                       | アーカイブ切替                                               |
| `delete(id): Promise<void>`                                      | 物理削除（明示操作のみ）                                     |
| `pickCandidates(filter: CandidateFilter, opts?): Promise<Restaurant[]>` | 決定用の候補集合（archived 除外、訪問済みは既定で含む）。`opts.limit` と `opts.orderBy = "decisionPrefilter"` でDB側の概算優先順による候補プール制限ができる |
| `countCandidates(filter: CandidateFilter): Promise<number>` | 決定用候補の件数。条件フォームの件数表示・緩和提案で全件ロードを避ける |
| `listCandidateFilterOptions(): Promise<{ areas: string[]; genres: string[] }>` | 決定条件フォームの選択肢をDBの distinct から返す |
| `search(criteria: RestaurantSearchCriteria): Promise<Restaurant[]>` | 探すタブの検索（archived のみ除外、更新順。[search-tab](../specs/search-tab.md)） |

次期機能（[feature-plan](../specs/feature-plan.md)）で加えたもの:

- 検索 `search(criteria, sort?, { ignoreActiveList })` は `searchScope: "all"` で住所・メモ・ラベルも対象にする。
  候補抽出は `restaurantIds` / `excludeIds` / `excludeUnknownBudget` / `recentVisitDays` に対応する。
- ピン留め（`updated_at` を変えない）、アーカイブ一覧と一括の復元、`addLabels(ids, { tagIds, areaIds })`（一括付与）。

## RestaurantMergeRepository

店舗同士の統合で動かす参照。`getReferences(id)` / `findActiveSessionIds(ids)` / `absorb(keepId, dropId, unrecordedVisits)`。
`absorb` は必ず transaction の中で呼ぶ。

## DraftRepository

下書き（[drafts](../specs/drafts.md)）。作成・取得・一覧・件数・更新・削除に加え、店舗の作成や追記と同じ transaction で使う
`consume(id, updatedAt)`（変わっていれば `DraftConflictError`）と `restore(draft)`（登録の取り消し）を持つ。

## ImageReferenceRepository

`listAll()` は店舗・訪問・下書きが使っている画像を、所有者を問わず返す。不要画像の整理で使う。

## SavedSearchRepository

探すタブの検索履歴とお気に入り条件セット（[search-tab](../specs/search-tab.md)）、
および決定モード共通フォームの条件履歴/お気に入り条件（[decide-flow](../specs/decide-flow.md)）。

| メソッド                                                               | 用途                                                             |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `listHistory(): Promise<SavedSearch[]>`                                | 探すタブの検索履歴（新しい順、最大 10 件）                       |
| `addHistory(criteria): Promise<void>`                                  | 検索履歴追加。空条件は無視、同一条件は時刻更新、上限超過の古い分は削除 |
| `listFavorites(): Promise<SavedSearch[]>`                              | 探すタブのお気に入り条件セット（新しい順）                       |
| `addFavorite(name, criteria): Promise<SavedSearch>`                    | 探すタブの条件を名前付きで保存                                   |
| `listDecisionHistory(): Promise<SavedSearch<CandidateFilter>[]>`       | 決定モードの条件履歴（新しい順、最大 10 件）                     |
| `addDecisionHistory(criteria): Promise<void>`                          | 決定条件履歴追加。空条件は無視、同一条件は時刻更新               |
| `listDecisionFavorites(): Promise<SavedSearch<CandidateFilter>[]>`     | 決定モードのお気に入り条件セット（新しい順）                     |
| `addDecisionFavorite(name, criteria): Promise<SavedSearch<CandidateFilter>>` | 決定条件を名前付きで保存                                  |
| `deleteFavorite(id): Promise<void>`                                    | お気に入り削除（検索/決定共通）                                  |

## TagRepository

| メソッド                                                 | 用途                    |
| -------------------------------------------------------- | ----------------------- |
| `listTags(): Promise<Tag[]>`                             | 全タグ（system + user） |
| `createTag(name, category, icon?): Promise<Tag>`         | ユーザータグ追加        |
| `setRestaurantTags(restaurantId, tagIds): Promise<void>` | 付け替え                |
| `seedSystemTags(): Promise<void>`                        | 初回プリセット投入      |

## VisitRepository

`AddVisitInput` は `restaurantId` 必須、`rating`/`memo`/`companion`/`revisit`/`photoUri`/`decisionSessionId` は任意（星のみで成立）。

| メソッド                                                      | 用途                                                                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `addVisit(input: AddVisitInput): Promise<Visit>`              | 訪問記録追加（restaurants.visited/visit_count/last_visited_at も更新）                                                        |
| `listRecent(): Promise<Visit[]>`                              | 記録タブ用に訪問を新しい順で取得                                                                                              |
| `listByRestaurant(restaurantId): Promise<Visit[]>`            | 履歴                                                                                                                          |
| `updateVisit(id, patch): Promise<Visit>`                      | 後から評価・メモ・写真・同行者を追記                                                                                          |
| `findPendingRecordPrompt(): Promise<DecisionSession \| null>` | 決定済みで未記録のセッション（記録うながしバナー用）。`visits.decision_session_id` 未参照 & `record_prompt_dismissed_at` NULL |

次期機能で加えたもの:

- `recordDecidedVisit(sessionId)`: ワンタップ記録。決定1件につき訪問は1件だけ（既存があればそれを返す）。
- `undoRecordedVisit(id, before)`: その取り消し。CSV 由来で履歴にない回数も記録前に戻す。
- `findBySession(sessionId)` / `searchVisits(query)`（店名・メモ・同行者、全期間）/ `listBetween(from, to)`（カレンダー）。

## StatsRepository

振り返り・統計ダッシュボード（[stats-dashboard](../specs/stats-dashboard.md)）。Pro 機能。
すべて読み取り専用の集計で、新規テーブルを持たず既存テーブルだけで完結する。
どのメソッドもアーカイブ済み店舗を母集合から除外する。

| メソッド                                                | 用途                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| `getSummary(): Promise<StatsSummary>`                   | KPI カードの件数。割合はゼロ除算を避けるため呼出側で算出する               |
| `listDormantWants(limit): Promise<Restaurant[]>`        | 眠っている行きたい（未訪問を保存が古い順に）                               |
| `listMonthlyVisits(months): Promise<MonthlyVisitCount[]>` | 月別訪問回数を古い順に。訪問0件の月も0で埋め、直近 N か月ぶんを必ず返す |
| `listTopGenres(limit): Promise<LabelVisitCount[]>`      | 訪問回数の多いジャンル上位（同数はジャンル名の昇順）                       |
| `listTopAreas(limit): Promise<LabelVisitCount[]>`       | 訪問回数の多いエリア上位（同数はエリア名の昇順）                           |
| `listMemoryHighlights(limit): Promise<MemoryHighlight[]>` | 思い出ハイライト（写真付きの訪問を新しい順に）                          |

## SettingsRepository

設定画面・通知（[home-and-decision-ux](../specs/home-and-decision-ux.md) §設定、[resurfacing](../specs/resurfacing.md)）。

| メソッド                                                     | 用途                                            |
| ------------------------------------------------------------ | ----------------------------------------------- |
| `getSettings(): Promise<UserSettings>`                       | 取得（初回は既定値をシード）                    |
| `updateSettings(patch): Promise<UserSettings>`               | 通知 ON/OFF・時間帯・頻度・寝かせ日数の更新     |
| `setNotifPermission(status: NotifPermission): Promise<void>` | 許可シートの結果反映（granted/denied/deferred） |

## ImportRepository

CSV 一括取り込み（[csv-import](../specs/csv-import.md)）。MVP 直後の初期拡張。

| メソッド                                            | 用途                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `parseCsv(file): Promise<ParsedRow[]>`              | CSV 解析（BOM/引用対応）と列推定                                                       |
| `importBatch(rows, mapping): Promise<ImportResult>` | 列マッピング適用 → 重複判定 → チャンク INSERT。`{ batchId, created, skipped, failed }` |
| `undoBatch(batchId): Promise<void>`                 | バッチで新規作成した行のみ削除                                                         |

外部サイトの OGP / メタタグ / 画像 / 本文は自動取得しない。取り込み時に得た URL は出典リンクとして保存する（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。

## DecisionRepository

| メソッド                                                      | 用途                                                                                         |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `startSession(mode, filter, opts?): Promise<DecisionSession>` | セッション開始（候補をスナップショット保存）。vote/ranking は `opts.participantCount` を渡し、必要に応じて `opts.candidateLimit` でDB候補プールを N 件に絞る |
| `getSession(id): Promise<DecisionSession>`                    | 取得                                                                                         |
| `recordSwipe(sessionId, restaurantId, result): Promise<void>` | swipe 結果記録                                                                               |
| `keptCandidates(sessionId): Promise<Restaurant[]>`            | swipe で残った最終候補集合                                                                   |
| `castVote(sessionId, restaurantId): Promise<void>`            | みんなで・投票制: 1 票を加算（候補の `tally`++）                                             |
| `castRanking(sessionId, ranked: string[]): Promise<void>`     | みんなで・順位制: 並べた順に加点（上位 3/2/1 等）を `tally` に加算                           |
| `dismissRecordPrompt(sessionId): Promise<void>`               | 記録うながしを閉じる（`record_prompt_dismissed_at` 設定）                                    |
| `complete(sessionId, decidedRestaurantId): Promise<void>`     | 決定確定（restaurants.last_suggested_at 更新）                                               |
| `cancel(sessionId): Promise<void>`                            | 中断                                                                                         |

次期機能で加えたもの: `startSession` の `restaurantIds` / `excludeIds`（検索結果からのガチャ、満席時の決め直し）、
`decideAlternative(sessionId, restaurantId)`（元の決定を残したまま、次の店を新しい決定として記録する）。

## アプリ層サービス（Repository の上）

Repository を組み合わせる純粋ロジック。ストレージ非依存でテスト可能（[implementation-patterns](../patterns/implementation-patterns.md)）。

- `registration.saveRestaurantForm` / `undoRegistration` / `appendToRestaurant` / `findDuplicateCandidates`: 登録・取り消し・追記・重複候補。
- `mergeRestaurants`: 登録済みの2店の統合。
- `shareIntake.intakeShare`: 共有受信の保存先（店舗・下書き・既存）を判定して1件だけ保存する。
- `decisionEngine.draw(filter)`: `pickCandidates` → 重み付き抽選 1 件（[scoring](../specs/scoring.md)）。
- `scoring.scoreCandidates(restaurants, context)`: 「今行くべきスコア」算出。
- `resurfacing.scheduleReminders()`: ローカル通知の再スケジュール（[resurfacing](../specs/resurfacing.md)）。

## Open Questions（解消済み）

- ~~REST / RPC / GraphQL / framework-native か~~ → **MVP は HTTP API なし**。アプリ内 Repository インターフェース。将来リモート化時に再検討。
- ~~メタデータ抽出は同期 / 非同期か~~ → **自動取得しない**。保存は即時完了し、URL は出典リンクとして保持する（[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- ~~スコアリングはサーバー / クライアントか~~ → **クライアント（端末内同期処理）**。
