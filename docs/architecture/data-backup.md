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
- 書き出しを定期的に促す仕組み（最終書き出し日時の表示は実装済み）。

## 不要画像の整理

差し替えや削除で参照されなくなった画像は、設定の「使っていない画像の整理」で消す
（`src/services/media/unusedImages.ts`）。店舗・訪問・下書きの参照を削除直前に読み直し、読めなければ1枚も消さない。
アプリを起動してから触れた画像と24時間以内の画像、アプリが付けた名前でないファイルは対象にしない。
