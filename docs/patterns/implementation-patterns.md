# 実装パターン

## 状況

確立済みの実装パターンはまだありません。

## 将来追加するセクション

- ルーティング
- 状態管理
- フォーム処理
- データ取得
- エラー処理
- バックグラウンドジョブ
- 通知スケジューリング
- メタデータ抽出

## 指針

最初の実装が入ったら、実際に使われているパターンだけを文書化してください。
技術選定は [tech-stack](../architecture/tech-stack.md)。ここでは実装時に従う具体パターンを定義する。コードが無い段階のため「最初に従うべき規約」として記述し、実装後に実態へ合わせて更新する。

## プロジェクト構成

ソースのルートフォルダは `src/` に統一する。`expo-router` は `app/` に加え `src/app/` も規定のルートとして自動認識するため、ルーティングも含めて全体を `src/` 配下に置ける。

```text
src/
  app/                      # expo-router 画面（ファイルベースルーティング）
    _layout.tsx
    (tabs)/
      _layout.tsx
      index.tsx             # ホーム「今日の一店」
      saved.tsx              # 保存タブ
      search.tsx             # 探すタブ
      history.tsx            # 閲覧履歴タブ
      records.tsx             # 記録タブ（思い出）
    decide/
      gacha.tsx
      swipe.tsx
      together.tsx           # みんなで（投票制/順位制）
      result.tsx
    restaurant/[id].tsx      # 店舗詳細
    restaurant-form.tsx       # 手動登録/編集の共通フォーム
    save.tsx                  # 共有/手動保存の保存完了画面
    settings.tsx
  domain/                   # 型・ドメインロジック（ストレージ非依存・純粋）
    models.ts
    scoring.ts
    decisionEngine.ts
    urlNormalize.ts
  data/
    repository.ts           # Repository インターフェース
    sqlite/                 # LocalSqliteRepository 実装
      client.ts              # expo-sqlite + Drizzle 接続
      schema.ts               # Drizzle スキーマ
      migrations/
      restaurantRepository.ts
      ...
  services/
    saveService.ts
    resurfacing.ts
  state/                    # Zustand ストア（決定セッション一時状態など）
  ui/                       # 再利用コンポーネント
  config/
    scoring.ts               # スコア重み等の調整値
```

## ルーティング

- `expo-router` のファイルベース。共有/通知からのディープリンクは画面パスに対応させる。
- 「決める」へは最短遷移（一覧を挟まない）。

## データ取得 / 状態管理

- **永続データ**: TanStack Query で Repository を呼ぶ。クエリキーは `['restaurants', filter]` 等。変更系（保存・訪問・アーカイブ）は mutation + `invalidateQueries`。
- **一時状態**: 決定セッション中のスワイプ進行などは Zustand（or セッション永続化が要るものは DB）。
- **DB は Repository 経由のみ**触る。画面が Drizzle / SQL を直接呼ばない（[repository-contract](../api/api-design.md)）。

## ドメインロジックの純粋性

- `scoring` / `decisionEngine` / `urlNormalize` は I/O を持たない純関数にし、Repository から渡されたデータだけで動かす。→ 単体テスト容易（[testing](../testing/strategy.md)）。

## 保存パターン

- 保存は即時 INSERT を基本にし、外部サイトの HTML / OGP / メタタグ / 画像 / 本文は自動取得しない（[save-flow](../specs/save-flow.md)、[ADR 0010](../adr/0010-no-embedded-web-search-or-remote-metadata.md)）。
- URL は `source_url` / `extra_urls` として保持し、ユーザーが必要なときに外部ブラウザや外部アプリで開く。
- アプリ内登録入口は `カメラ撮影` / `保存済み画像` / `シンプル新規追加` の 3 つ。画像起点は画像 URI を
  `restaurant-form` へ渡し、フォーム保存時に `source_type = screenshot` / `thumbnail_url` 付きで作成する。
- 登録フォームでは、ユーザーが URL 欄に手入力・貼り付けした値だけを保存する。アプリ内 WebView 検索補助は持たない。
- 登録フォームのシーンは `situation` タグを複数選択し、保存時に `restaurant_tags` を付け替える。
- ホームと保存タブの登録入口は `src/ui/RestaurantRegistrationActions.tsx` を共用する。
- 登録フォームの自由タグは既存タグからの複数選択 + `custom` タグ追加で扱う。タグの `icon` は任意で、表示時は
  `icon + name` のチップにする。
- 入力欄のある画面は外枠に `KeyboardAvoidingScreen`（`src/ui/`）を使う。Android も画面全体に描画しており、
  キーボードを開いてもウィンドウが縮まないため、`KeyboardAvoidingView` を iOS だけで有効にすると欄が隠れる。

## エラーハンドリング

- ユーザー操作起因のエラーのみ UI 表示（保存名未入力など）。
- ネットワークに依存しない保存を基本とする。ユーザー操作起因以外の失敗は保存を妨げない。
- 例外は境界（service / repository 呼び出し）で捕捉し、ドメイン層に漏らさない。

## 日時 / ID

- ID は UUID v4（`crypto.randomUUID` 相当）。
- 日時は UTC ISO8601 文字列で保存、表示時のみローカル変換。

## マイグレーション / シード

- Drizzle マイグレーションをコミット。起動時に未適用分を適用し、初回にシステムタグをシード（[schema](../database/schema.md)）。
- 実装: `.sql` マイグレーションを Metro でそのまま `require` できるよう `metro.config.js`（`sourceExts` に `sql` 追加）と
  `babel.config.js`（`babel-plugin-inline-import`）を設定。`src/data/sqlite/bootstrap.ts` が
  `drizzle-orm/expo-sqlite/migrator` の `migrate()` → `ownerId.ts` の owner 解決 → `tagRepository.seedSystemTags()`
  の順で実行し、ルートレイアウト（`src/app/_layout.tsx`）が完了までスプラッシュ的な待機画面を出す。
- `docs/database/schema.md` の変更時は `npx drizzle-kit generate` でマイグレーションを再生成する。

## データ層の実装パターン

- **owner 解決**（[ADR 0003](../adr/0003-anonymous-auth-upgrade.md)）: `src/data/sqlite/ownerId.ts` の
  `getOwnerId()` が `expo-secure-store` から読み書きし、`app_user` / `user_settings` の既定行を作成する。
  各 Repository はコンストラクタ第2引数 `ownerIdProvider`（既定値 `getOwnerId`）を持ち、
  結合テストではこれをフェイクに差し替えて `expo-secure-store` / `expo-sqlite` への依存を切る。
- **行 ↔ ドメイン変換**: `src/data/sqlite/mappers.ts` に集約（snake_case行→camelCaseドメイン型、
  タグの N+1 回避のためのバッチ読み込み、決定セッション+候補の組み立てなど）。複数 Repository から共有する。
- **Repository 間の依存**: `SqliteDecisionRepository` は `pickCandidates` のために `RestaurantRepository` を
  コンストラクタで受け取る（`src/data/sqlite/index.ts` で restaurants を先に生成してから渡す）。

## テスト（Repository 結合）

- `expo-sqlite` は Jest 上で動かないため、Repository の結合テストは `better-sqlite3` に同じ Drizzle スキーマを適用して行う
  （`src/data/sqlite/testDb.ts` の `createTestDb()`）。生成済みマイグレーション SQL をそのまま再生してスキーマの乖離を防ぐ。
- `expo-crypto`（ID 採番）は Jest 環境にネイティブ実装が無いため `jest.setup.js` で Node の `crypto.randomUUID` にモックする。

## ホーム「今日の一店」

- 抽選は純関数 `src/domain/todayPick.ts` の `pickTodaysOne(candidates, now)`。ローカル日付キーを
  シードにした決定的乱数（mulberry32）で `weightedRandomPick` を回すため、永続化なしで「1日1店」が成立する。
- 母数は `restaurants.pickCandidates({}, { limit: DECISION_PREFILTER_LIMIT, orderBy: "decisionPrefilter" })`
  （訪問済みも含む未アーカイブ候補をDB側の概算優先順で絞る）。全体件数は
  `restaurants.countCandidates({})` で別取得し、件数表示で全行ロードしない。`last_suggested_at` が
  当日の店は当日の候補プールから外れ、全滅で `exhausted`（空状態）、保存ゼロで `empty`（コールドスタート）を返す。
- スキップは `restaurants.update(id, { lastSuggestedAt: now })` → invalidate で差し替え。取り消しは
  スキップ前の値を書き戻す。「未提案」への復元のため、`update` は `lastSuggestedAt` キーが明示的に
  `undefined` で渡された場合に NULL クリアする（`"lastSuggestedAt" in patch` で判定）。
- 即決は `decisions.startSession("gacha", ...)` → `complete(sessionId, restaurantId)` してから
  `decide/result` へ `restaurantId` を渡して遷移する。決定画面は complete 済み前提の表示専用。
- 外部マップ遷移は `src/services/externalMap.ts` の `buildExternalMapUrl`（GoogleマップURLはそのまま、
  それ以外は店名+エリアの検索URL。http/https のみ）。

## 決定モード共通: 条件選択フォーム

- `src/ui/CandidateFilterForm.tsx` をガチャ/スワイプで共用する。フィルタ選択肢は Repository の
  `listCandidateFilterOptions()` でDBの distinct 値から導出（エリア/ジャンル、シーンは `situation`
  カテゴリのタグを `tagIds` として渡す。`f_context` にも効く）。人数は絞り込みに使える
  店舗データが無いため MVP では出さない。
- 件数表示と候補ゼロ判定は `countCandidates(filter)` を使い、条件フォームのために候補全件をロードしない。
- 候補ゼロ時は各フィルタ（訪問状態の絞り込みを含む）を 1 つ外した場合の件数を計算して
  「◯◯条件を外すと 5 店」を提示し、保存導線へフォールバックする（docs/specs/decide-flow.md #edge-cases）。
- 送信ボタンのラベルと件数文言（`submitLabel` / `buildCountText`）だけをモード側が差し替える。

## 決定モード「ガチャ」

- 画面は `src/app/decide/gacha.tsx` の 1 ファイルで、条件選択→結果カードをローカル state（`result`）で切り替える。
- 「この条件で回す」で `decisions.startSession("gacha", filter, { candidateLimit: DECISION_PREFILTER_LIMIT })`
  （候補スナップショット永続化・既存 active の cancel は Repository 側）。抽選自体はDB側で同じ上限・概算優先順に
  絞った候補プールに対して、画面側でドメイン純関数
  `scoreCandidates` → `weightedRandomPick` を実行する。「もう一回」は同一セッションのまま
  `rerollPick`（直前候補の重みを `REROLL_DECAY_FACTOR` 倍に減衰）。DB 書き込みは無い。
- 「ここにする」で `decisions.complete`（`last_suggested_at` 更新込み）→ `decide/result` へ遷移
  （ホーム即決と同じ合流点）。
- 提案理由は `src/domain/scoring.ts` の `buildSuggestionReasons`（寄与 = 重み × f 値の上位 3 件を
  定型文へ変換。しきい値未満の要素は出さない）。

## 決定モード「スワイプ」

- 画面は `src/app/decide/swipe.tsx`。条件選択（共通フォーム）→カード振り分け→最終候補の
  3 段階で、進行中の一時状態（キュー・履歴）は `src/state/decisionSessionStore.ts`（Zustand）に持つ。
  画面ローカルは `filter` と途中終了フラグ（`ended`）のみ。
- 「この条件でスワイプ」で `decisions.startSession("swipe", filter, { candidateLimit: SWIPE_QUEUE_LIMIT })`（候補は `swipe_result =
pending` で永続化）。提示キューはドメイン純関数 `buildSwipeQueue`（スコア降順・既定
  `SWIPE_QUEUE_LIMIT` = 10 件。初期順は未決事項のため v1 はスコア順を採用）。
- 振り分けはストアへ即時反映し、`recordSwipe`（kept/rejected）は後追いで書く。Undo は
  ストアの履歴末尾をキュー先頭へ戻し、DB へは `pending` を書き戻す（1 手のみ）。
- さばき終える or 「ここまでにして候補を見る」で最終候補へ。0 件=条件やり直し導線、
  1 件=即確定提示、複数=「ルーレットで決める」（`uniformPick` の等確率）or 一覧タップで決定。
  ルーレットは結果を先に `uniformPick` で確定し、ガチャと同じカード高速切替→減速の演出を挟んでから
  `decisions.complete` する。
  確定はどれも `decisions.complete` → `decide/result` 合流（ガチャと同じ）。roulette 専用画面は
  作らず swipe 画面内で完結させる（docs/specs/decide-flow.md #モード3）。

## 決定モード「みんなで」

- 画面は `src/app/decide/together.tsx`。条件選択（共通フォーム）→決め方・人数の設定→
  回し決め→結果の 4 段階をローカル state（`stage`）で切り替える。参加者進行は画面ローカルで
  完結するため Zustand ストアは使わない（swipe のキュー/履歴とは形が合わない）。
- 条件選択では候補数を 3 件 / 5 件から選べるようにし、既定は 3 件。`pickCandidates` の母集合を
  `scoreCandidates` でスコア降順に並べ、選択された候補数ぶんだけ回し決めに出す。
- 「はじめる」で `decisions.startSession("vote"|"ranking", filter, { participantCount, candidateLimit })`
  （候補スナップショット永続化は Repository 側）。人数は 2〜12 人のステッパー、既定 3 人。
  候補 1 件は回さず即確定提示（docs/specs/decide-flow.md #edge-cases）。
- 集計は画面ローカルの `tally`（Record）へ即時反映し、DB 書き込み（`castVote` /
  `castRanking`）は後追い。投票制は 1 人 1 票、順位制は行きたい順のタップで最大
  `RANKING_PICK_LIMIT`（=3）件を選び、加点は `rankingPoints`（3/2/1 点、v1 暫定）。
  参加者個人の識別子は保存しない。
- 各参加者の確定後は「次の人に渡してください」の受け渡し画面を挟み、全員終了で
  `tallyWinners`（ドメイン純関数）で tally 最大の店を決定。同点 1 位は未決事項のため
  v1 はルーレット（`uniformPick` の等確率）か同点候補のタップで決着する。
  確定は `decisions.complete` → `decide/result` 合流（他モードと同じ）。

## 訪問記録

- 訪問記録フォームは `src/app/visit-form.tsx`。`restaurantId` を必須パラメータ、決定からの記録では
  `sessionId` も受け取り、`visits.addVisit({ restaurantId, decisionSessionId })` で保存する。
  星評価だけでも完了でき、同行者・メモ・再訪意向は任意。
- `visits.addVisit` は `visits` 追加と合わせて `restaurants.visited` / `visit_count` /
  `last_visited_at` を更新する。記録後は `["visits"]` / `["restaurants"]` /
  `["pendingRecordPrompt"]` を invalidate する。
- ホームの記録うながしは `visits.findPendingRecordPrompt()` で取得し、当日決定分は画面側で出さない。
  「記録する」は `visit-form` へ遷移し、閉じる操作は `decisions.dismissRecordPrompt` を呼ぶ。
- 記録タブは `visits.listRecent()` を使い、月別タイムラインとして表示する。店舗名などの表示情報は
  `restaurants.findById` で補う。
- 店舗詳細は `visits.listByRestaurant(id)` で訪問履歴を表示し、同画面から記録フォームへ遷移できる。

## 振り返り・統計ダッシュボード

- 画面は `src/app/stats.tsx` の 1 ファイル（スクロール 1 枚）。集計は `SqliteStatsRepository`
  （`stats.getSummary()` / `listDormantWants` / `listMonthlyVisits` / `listTopGenres` /
  `listTopAreas` / `listMemoryHighlights`）に閉じ、UI は生 SQL を持たない。
  表示件数は `src/config/stats.ts` に分離する。
- 画面側は 6 本の集計を `Promise.all` でまとめた 1 つの `useQuery(["stats"])` で取る。
  `["stats"]` を明示的に invalidate している箇所は無く、開き直したときの
  refetch-on-mount（`staleTime` 既定 0）で最新化される前提。
- **月バケットはローカル時刻で振り分ける**。SQL の `strftime` は UTC で切れてしまい、記録タブの
  月見出し（`new Date(iso).getMonth()`）と境界がずれるため、SQL は最古バケット開始時刻での
  絞り込みだけを行い、集約は JS 側で行う。
- チャートはライブラリを使わず `View` の高さ／幅で描く（棒・横棒のみで足りるため依存を増やさない）。
- **Pro ゲート**は `ProSection` でセクション単位に掛ける。未購入時は中身を `opacity: 0.25` +
  `pointerEvents="none"` で薄く見せたうえに「Pro で見る」を重ね、タップで
  `showProUpsell`（`src/services/entitlement/upsell.ts`）。サマリーだけは無料で実値を出す。
- 「この中から決める」は `decide/gacha` へ `filter` パラメータ（`CandidateFilter` の JSON 文字列）を
  渡す。ガチャ側は `parseCandidateFilterParam`（`src/domain/candidateFilterCriteria.ts`）で復元し、
  壊れた値・未知のキーは条件なしに落とす。

## 通知

- `expo-notifications` の権限要求は初回起動を避け、適切なタイミングで（[resurfacing](../specs/resurfacing.md)）。
- スケジュールはアプリ起動/フォアグラウンド時に再評価。

## まだ作らない

- リモート同期 / `SupabaseRepository`（インターフェースのみ用意）。
- グループ決定の状態同期。
- 抽象化のための抽象化（[coding standards](../standards/coding.md)）。実際に使うパターンのみ追加する。
