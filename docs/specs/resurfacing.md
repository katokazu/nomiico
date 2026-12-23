# 思い出す / リサーフェシング (Resurfacing)

> [あとで整理](drafts.md) の下書きは自動提案の対象外。[ピン留め](pinned-restaurants.md) は通知の候補や優先度を変えない。

関連: [product-overview](../domain/product-overview.md) §4「思い出す」/ [ADR 0002](../adr/0002-local-first-with-sync-seam.md) / [scoring](scoring.md)。

## Goal

アプリを開かなくても、保存したまま埋もれた候補を行動につながる形で思い出させる。

## 制約

- サーバーを持たないため、**端末ローカルのスケジュール通知**（`expo-notifications`）のみを使う（[ADR 0002](../adr/0002-local-first-with-sync-seam.md)）。サーバー Push はリモート導入後。
- 通知は「整理して/入力して」ではなく「行こう」のきっかけにする（[product-overview](../domain/product-overview.md) §4）。

## 通知の種類（MVP）

| 種類 | トリガ | 例文 |
|---|---|---|
| 寝かせ候補の再浮上 | 保存から N 日経過 & 未訪問 & 未提案 | 「143日前に保存した焼鳥屋、まだ行きたい？」 |
| 今週の未消化候補 | 週次定期 + スコア上位 | 「今週まだ行けていない人気候補があります」 |
| 「まだ行きたい？」確認 | 長期未訪問（例 180 日超） | 「この店、まだ行きたい？ [行きたい] [アーカイブ]」 |

MVP で見送り（座標/天気が必要）:

- 現在地付近通知（GPS、将来）。
- 天気・気温連動（API、将来）。

## スケジューリング

- 端末ローカル通知は OS の保留枠に限りがあるため、**直近 N 件のみ先行スケジュール**し、アプリ起動・フォアグラウンド復帰時に再評価して入れ替える。
- 1 日あたりの通知上限（既定 1 件）と時間帯（既定 11:00 / 17:00 など食事前）を設定で持つ。
- 候補選定は [scoring](scoring.md) のスコア上位から、`last_suggested_at` を考慮して多様性を確保。

## 通知タップ後の遷移

- 通知から直接「決める」体験へ入る（一覧を経由しない、[product-overview](../domain/product-overview.md) §6）。
- 「まだ行きたい？」通知はアクションボタンで `行きたい`（desire 据え置き / last_suggested 更新）/ `アーカイブ`（archived=1）を即実行。

## Functional Requirements

- 通知許可は初回保存より後の適切なタイミングで要求（初回起動でいきなり求めない＝入力/許可を求めない思想）。具体UXは初回保存後の文脈付きシート（[home-and-decision-ux](home-and-decision-ux.md) §設定、[mockups/detail-input-settings.html](../../mockups/detail-input-settings.html)）。
- 通知設定（頻度・時間帯・ON/OFF）を設定画面に置く。設定はホーム右上の歯車から入る（[home-and-decision-ux](home-and-decision-ux.md) §設定とその入口）。
- 通知発火時に `last_suggested_at` を更新し、短期間の重複提案を防ぐ。

## Edge Cases

- **通知未許可**: アプリ内ホームの「今日のおすすめ」枠でのみ再浮上（通知に依存しない）。
- **候補が少ない/全訪問済み**: 通知を出さない（空振り通知を避ける）。
- **OS の保留枠超過**: 先行スケジュール数を絞り、起動時に再投入。

## 実装状況

実装済み（MVP）:

- 候補選定と通知枠の計画は純関数 `src/domain/resurfacingPlan.ts`（テスト: `resurfacingPlan.test.ts`）。調整値は `src/config/resurfacing.ts`。
  - 対象: 未アーカイブ・未訪問・保存から `resurface_after_days`（既定 90）日以上・直近 30 日（`RESURFACE_SUPPRESS_DAYS`）に提案していない店。[scoring](scoring.md) のスコア降順（同点は保存の古い順）。
  - 通知枠: 設定時刻（未設定なら 11:00 / 17:00）のうち現在より後の枠を、1 日上限（既定 1）まで時刻順に採る。当日の早い枠が過ぎていれば後の枠を使う。先行スケジュールは 7 日以内・最大 10 件。1 枠 1 店で計画内の重複なし（候補が足りなければ枠を余らせる＝空振り通知なし）。
  - 文面: 保存から 180 日（`STILL_WANT_AFTER_DAYS`）以上は「まだ行きたい？」確認（`stillWant`、アクション `行きたい`/`アーカイブ`）、未満は寝かせ候補の再浮上（`dormant`）。
- `src/services/resurfacing.ts` の `scheduleReminders`: 前回計画の発火済み分を `last_suggested_at` に反映 → 予約全取消 → ON/OFF と OS 許可を確認 → 計画を予約し `user_settings.resurfacing_plan` に保存。ローカル通知は発火時にコードを動かせないため、「発火時の `last_suggested_at` 更新」は次回起動/復帰時の反映で代替する。expo-notifications 依存は `src/services/notifications/expoNotifier.ts` に分離（`Notifier` 抽象、テストは偽実装）。
- 再スケジュール: ルート `_layout` の `useResurfacingRuntime`（`src/services/notifications/runtime.ts`）が DB 準備完了時と `AppState` の active 復帰時に実行。設定変更時も入れ替える。
- 通知タップ: `useLastNotificationResponse`（コールドスタート含む）で受け、`last_suggested_at` を更新して店舗詳細 `restaurant/[id]` へ直接遷移（下部の「ここにする」で決定）。`アーカイブ` アクションは即 `archived=1`。
- 通知許可: 初回の新規保存（共有シート保存 `save` / 手動登録 `restaurant-form`）完了後、`notif_permission_status = unasked` のときだけルートの文脈付きシート（`src/ui/NotificationPermissionSheet.tsx`）を出す。「あとで」は `deferred`。OS で許可済み/拒否済みならシートは出さず状態だけ合わせる。
- 設定画面: 通知 ON/OFF（OS 未許可ならその場で許可要求、拒否時は端末設定へ案内）・時間帯（11/12/17/18/20 時から複数選択）・1 日の上限（1/2 件）。

未実装:

- 「今週の未消化候補」（週次定期 + スコア上位）通知。
- 現在地付近・天気連動（上記のとおり MVP 見送り）。

## Open Questions

- 寝かせ再浮上の N 日（初期値 90 日想定）と週次のタイミングは実データで調整。
- アプリ未起動が長期間続く場合の再スケジュール限界（ローカル通知の宿命。現状は先行 7 日・最大 10 件で途切れる）をどう案内するか。
