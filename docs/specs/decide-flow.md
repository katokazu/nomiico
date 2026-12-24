# 決定フロー (Decide Flow)

> 後続で足した動き: 抽選の件数と選び方・決定履歴・取り消し・手渡しは [後続仕様](follow-up/decision.md) を優先する。状況は [進捗表](follow-up/implementation-progress.md)。

> キープ・引き直し・除外・満席時の決め直しの受け入れ条件は [choice-and-visit](choice-and-visit.md) G1〜G10、候補の共有は [restaurant-sharing](restaurant-sharing.md) を参照。共有だけではセッションを完了しない。

関連: [ADR 0005](../adr/0005-decision-engine-scope.md) / [scoring](scoring.md) / [decision-session model](../domain-models/decision-session.md)。

## Goal

保存済み候補から「今日どこに行くか」を 1 件に確定する。MVP は同一端末で完結する gacha / swipe / roulette と、1 台を回す「みんなで」vote / ranking（[ADR 0005](../adr/0005-decision-engine-scope.md) 改訂）。

## Non-Goals

- 真の複数端末同期を要するグループ決定（draft / tournament）。リモート導入後。
- 検索・一覧管理を主役にすること。

## 共通: 候補抽出

全モードの起点は `pickCandidates(filter)`（[repository-contract](../api/api-design.md)）。

- 既定で `archived = 1` と、閉業・休業中の店を除外。訪問済みは既定で含み、フィルタ `excludeVisited` で「訪問済みを除く」、`visitedOnly` で「訪問済みのみ」に絞れる（UI上は排他）。
- フィルタ条件（任意・AND）: `area` / `genre` / `people` / `scene` / `budgetMax` / `tagIds` / `excludeVisited` / `visitedOnly` / `recentVisitDays`（最近行った店を除く） / `excludeUnknownBudget` / `hallOfFame` / 評価レンジ。
- お気に入りのみ: `favoriteOnly = true` でお気に入りの店だけに絞る。
- 評価レンジ: 行きたい度・個人的評価それぞれに下限/上限（0〜5、両端含む）を指定できる（`desireLevelMin/Max` / `personalRatingMin/Max`）。下限0・上限5は「指定なし」としてフィルタに含めない。0は未評価も含む。
- `tagIds` はシーン(situation)タグと汎用タグの両方を受け、いずれかを持つ店に絞る（OR）。条件フォームには「シーン」「タグ」の 2 セクションとして出す。
- ジャンルの選択肢はジャンルマスタ（[schema.md](../database/schema.md) `genres`）のアイコン/色付きチップで表示する。
- `hallOfFame = true` は殿堂入り店のみに絞る。殿堂入りは訪問済みが前提のため、このとき訪問済み除外は適用しない。`visitedOnly` とは併用できる。
- 条件を使ってガチャ/スワイプ/みんなでへ進んだ場合、その条件を「条件履歴」として保存する。空条件は保存しない。同一条件は履歴を増やさず新しい順へ更新する。
- よく使う決定条件は名前を付けて「お気に入り条件」として保存できる。決定条件の履歴/お気に入りは探すタブの検索履歴とは分離して表示する。
- 候補ゼロ時のフォールバック（後述 Edge Cases）。

## モード 1: ガチャ (gacha)

### UX

```text
条件: エリア / ジャンル / 人数 / シーン / 予算   ← すべて任意
[決める]
  ↓
結果カード
〇〇酒場 / 徒歩8分(*) / 保存から143日 / 行きたい度★★★★★
理由: 友達タグ・しばらく出ていない候補
[ここにする]   [もう一回]
```
(*) 距離は座標が無い MVP では非表示 or 「最寄駅」表示（[ADR 0004](../adr/0004-metadata-extraction-strategy.md)）。

### ロジック

1. `pickCandidates(filter)` で母集合取得。
2. `scoring.scoreCandidates` で各候補にスコア付与（[scoring](scoring.md)）。
3. **重み付きランダム抽選**（スコアを重みに）で選出。決定的トップ提示ではなく、毎回少し違う楽しさを担保。
   - 抽選モードは 2 つ。「1件おまかせ」は 1 件を即提示。「3件から選ぶ」は非復元の重み付き抽選で 3 件（母集合が少なければ全件）を提示し、最後の 1 件はユーザーが各カードの「ここにする」で選ぶ。
4. 抽選演出: 「抽選中…」表示とともに候補カードが高速で切り替わり、ルーレットのように減速して結果を開示する（結果自体は演出前に確定済み。候補が 1 店だけなら演出なし）。
5. 引き直し（`src/domain/gachaRounds.ts`）: 代わりがある限り直前の候補は避ける。3件モードでは店ごとにキープして、残りの枠だけを
   引き直せる。新しい候補がないときは理由を出して引き直さない。前の結果に戻る・今回の履歴・今回だけ除外も同じセッション内で扱う。
   演出はタップで飛ばせ、結果は変わらない。
6. 「ここにする」: セッションを `complete`、`decided_restaurant_id` 設定、`last_suggested_at` 更新、外部地図への導線提示。

## モード 2: スワイプ (swipe)

### UX

```text
〇〇食堂 / 焼鳥 / 3000円 / 友達・駅近
[今回は違う]  [候補にする]
  ↓ 5〜10 件さばく
最終候補: 3 件 → [ルーレットで決める] / 一覧から選ぶ
```

### ロジック

1. `startSession('swipe', filter)` で候補をスコア順（or シャッフル）に提示キュー化。
2. 各カードで `recordSwipe(sessionId, restaurantId, 'kept'|'rejected')`。振り分けは下部ボタンに加えて、カードの左右フリック（右=候補にする / 左=今回は違う）でも行える。カードはマッチングアプリ風の縦長大型カードで、次のカードを背後に薄く見せる。
3. 一定枚数（既定 10、母集合が少なければ全件）さばくか、ユーザーが終了。
4. `keptCandidates(sessionId)` が最終候補集合。
5. 1 件なら即確定提示。複数ならルーレットへ。ルーレットは gacha と同じく候補カードが高速で切り替わり、減速してから確定する演出を入れる。
6. **取り消し（Undo）**: 直前のスワイプを 1 回戻せる（誤操作対策、[security/usability 改善案](../standards/security.md)）。
7. **中断してやり直す**: 振り分けの途中でセッションを `cancel` し、条件選択からやり直せる。

## モード 3: ルーレット / 最終決定 (roulette)

- swipe の `kept` 集合、または任意の手動選択集合から 1 件をランダム確定。
- gacha の抽選ロジックを再利用（スコア重み or 等確率を選択可、MVP は等確率で十分）。
- gacha の抽選演出と同じく、候補カードの高速切替→減速→確定の流れを使う。結果自体は演出前に確定済みとする。
- 確定後は gacha と同じ完了処理。

## モード 4: みんなで / 回し決め (vote / ranking)

1 台のスマホを友人間で回し、順番にタップする。招待リンク・アカウント・同期サーバー不要（[home-and-decision-ux](home-and-decision-ux.md) §経路4）。条件指定画面で候補数を 3 件 / 5 件から選び、既定は 3 件とする。`startSession('vote'|'ranking', filter, { participantCount, candidateLimit })` で開始し、母数は他モードと同じ `pickCandidates` か保存タブからの手選択集合を使うが、実際に回し決めで提示・永続化する候補はスコア降順の上位 N 件に絞る。

### 投票制 (vote)

1. 候補一覧を提示。現在の参加者が 1 票を入れる → `castVote(sessionId, restaurantId)`（候補の `tally`++）。
2. 「次の人へ」で人数ぶん繰り返す（進捗「3 / 4人目」は `participant_count` と記録済み票数から算出）。
3. 全員終了で `tally` 最大の候補に決定 → `complete`。

### 順位制 (ranking)

1. 候補を好きな順に並べる → `castRanking(sessionId, ranked[])`。上位から 3/2/1 …（配分は未決、下記）を `tally` に加算。
2. 人数ぶん繰り返す。
3. 全員ぶんの合計 `tally` が最大の店に決定 → `complete`。同点時の決着は未決。

### ロジック共通

- 参加者個人の識別子は保存しない（集計のみ）。中断復帰時は記録済み `tally` と票数から続行。
- 決定後は他モードと同じ完了処理（外部マップ・記録うながし）へ合流。

## 完了後（Go）

- 決定画面（`decide/result`。全モード共通の合流先）は確定店のサマリカード（画像・行きたい度/個人的評価・状態アイコン・ジャンル/エリア/最寄駅/予算・住所・タグ）を表示し、タップで店舗プレビューを開ける。
- 登録URL（`source_url` + `extra_urls`）に Googleマップ URL があればそれを外部で開き、なければ店名+エリアのマップ検索 URL を開く（`buildExternalMapUrl`）。
- 「行ってきた」導線 → [post-visit フロー](user-flows.md#post-visit-flow)（軽い星評価）。

## Functional Requirements

- セッションは [schema](../database/schema.md) `decision_sessions` / `decision_candidates` に永続化（中断復帰可能）。
- 同時にアクティブなセッションは 1 つ（新規開始時に既存 active を cancel）。

## Edge Cases

- **候補ゼロ**: フィルタ（訪問状態の絞り込みを含む）を段階的に緩める提案（「ジャンル条件を外すと 5 件」）。それでもゼロなら保存導線へ。
- **満席・定休日だった**: 決定画面から別のお店を選べる。元の決定は履歴に残し、記録うながしだけを止める。ガチャは同じ条件と対象から、スワイプ・みんなでは残った候補から選ぶ。
- **候補 1 件**: 抽選せず即提示。
- **アプリ再起動でセッション中断**: `active` セッションを復帰提示。

## Open Questions

- gacha の重み付き抽選とスコア順提示のどちらをスワイプ初期順にするか（A/B 余地）。
- ranking の加点配分（候補数可変。上位 3 件に 3/2/1 が有力だが未確定）。
- vote 同票 1 位時の決着（ルーレットへ流す等）。
