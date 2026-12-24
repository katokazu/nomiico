# データ保全（OS バックアップ・機種変更）

端末ローカル SQLite ファースト（[ADR 0002](../adr/0002-local-first-with-sync-seam.md)）のため、
端末を失うとデータも失われる。アプリ側の書き出し（軽量 CSV / フルバックアップ）に加え、
OS のバックアップ・機種変更の引き継ぎでデータが戻るようにしておく。

## 保存場所

| データ          | 場所                                   | 備考                                       |
| --------------- | -------------------------------------- | ------------------------------------------ |
| SQLite          | `documentDirectory/SQLite/nomiico.db`  | expo-sqlite 既定。Android は `files/SQLite/` |
| 登録画像        | `documentDirectory/images/`            | `src/services/media/persistImage.ts` でコピー |
| owner_id        | expo-secure-store + `app_user` テーブル | SecureStore は引き継がれない前提（下記）     |

## Android

- 自動バックアップ（クラウド / 機種変更）の対象は `plugins/withAndroidBackupRules.js` が生成する
  `nomiico_backup_rules.xml`（Android 11 以下）と `nomiico_data_extraction_rules.xml`（12 以上）で定める。
- 含めるもの: `files/SQLite/`、`files/images/`、SharedPreferences。
- 除外するもの: SharedPreferences の `SecureStore`。端末固有の鍵で暗号化されていて別端末では復号できないため。
- expo-secure-store 既定のルールは SharedPreferences しか含めず DB と画像が対象外だったので、
  `app.json` で `configureAndroidBackup: false` にして上記に置き換えている。
- `android/` は生成物（gitignore）なので、反映には `npx expo prebuild --platform android` が必要。

## iOS

- `Documents/` 配下（SQLite・画像）は iCloud バックアップに含まれる（未検証）。
- アプリ領域の絶対パスは再インストールや復元で変わるため、画像は DB に相対パスで保存する
  （[schema.md #画像パス](../database/schema.md#画像パス)）。

## owner_id の引き継ぎ

- DB だけが復元され SecureStore が空の場合、新しい owner_id を作るとすべてのデータが見えなくなる。
- そのため SecureStore が空なら、DB に残っている `app_user`（最古の1行）を owner_id として引き継ぎ、
  SecureStore に保存し直す（`src/data/sqlite/ownerId.ts`）。

## 未検証・残課題

- 実機でのバックアップ→復元の確認（Android: `adb shell bmgr backupnow <package>` と
  `bmgr restore`、iOS: iCloud バックアップからの復元）。

## 復元前の確認と書き出しの検査

- フルバックアップは書き出し直後に読み直し、件数・参照・画像の一致を確かめてから共有する（`src/services/backup/bundle.ts` の
  `validateBundle`、版は `BUNDLE_VERSION`）。古い版も読める。
- 復元は、追加・変更・そのままの件数と、足りない画像・空き容量を示してから、本人の確認後に1つのトランザクションで行う。
  途中で失敗すると DB は元のままで、先に書いた画像は後片付けする（`src/services/backup/restore.ts`）。
- 書き出しの案内は、前回の書き出しからの日数と増えた件数で決める（`src/domain/backupReminder.ts`）。日数は仮の値。

## フルバックアップに含める設定と履歴

- 版3のまま、ラベル・リスト・スマートリスト・保存した条件・表示設定（`setup`）と、決めた履歴（`decisions`）を任意の項目として足した。
  無いファイルや旧版も読める。読み取りは `src/services/backup/setup.ts`、書き込みは `src/data/sqlite/setupRepository.ts`。
- 条件が指すラベル・ピンは、復元先の ID に付け替える。相手が分からない条件は、広げずに「要修正」のまま残す。
- 端末に既にある設定は上書きしない。同じ名前のスマートリストがあれば、固定リストは「名前（復元）」で作る。
- 取り込みを取り消すと、戻した店と履歴は消える。戻した設定・ラベル・リストは残る。
- 手渡し中の印、登録中の入力の控え、復元途中の印は書き出さない。

## 開けなくなったとき

- 移行や DB の読み込みに失敗したら、消さずに復旧画面を出す。再試行と、DB ファイルをそのまま書き出す救出ができる
  （`src/data/sqlite/rescue.ts`）。
- 診断（`src/services/diagnostics/`）は件数・版・容量だけを出し、店名・メモ・URL・所有者 ID を含めない。
- DB にあるのにファイルが無い画像は、設定の診断から一覧にして選び直せる（`src/app/missing-images.tsx`）。

## アプリロックの範囲

- 端末の生体認証・画面ロックを使い、起動時と復帰時に確認する（`src/services/lock/appLock.ts`）。認証情報は保存しない。
- 猶予時間は `src/config/appLock.ts`（仮の値で0秒）。端末の画面ロックを外すとアプリロックも解除し、そのことを伝える。
- 通知・ウィジェット・Android のアプリ切り替え画面の縮小表示は保護されない。iOS は切り替え中に目隠しを出す。

## 不要画像の整理

差し替えや削除で参照されなくなった画像は、設定の「使っていない画像の整理」で消す
（`src/services/media/unusedImages.ts`）。店舗・訪問・下書きの参照を削除直前に読み直し、読めなければ1枚も消さない。
アプリを起動してから触れた画像と24時間以内の画像、アプリが付けた名前でないファイルは対象にしない。
