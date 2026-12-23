import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

import type { Draft, Restaurant } from "@/domain/models";

import { buildRestaurantsCsv } from "./exportCsv";

/**
 * 保存済み店舗の CSV エクスポート (docs/specs/pro-features.md #Pro、docs/specs/csv-import.md)。
 * バックアップ/移行のための一方向書き出し。CSV 生成は exportCsv.ts の純関数に委ねる。
 */

/** 端末で共有可能かどうか(iOS シミュレータ等では false のことがある)。 */
export async function canShare(): Promise<boolean> {
  return Sharing.isAvailableAsync();
}

/**
 * 店舗一覧を CSV ファイルに書き出し、共有シートを開く。
 * ファイルはキャッシュ領域に置き、外部送信はしない(共有先はユーザーが選ぶ)。
 */
export async function exportRestaurantsToCsv(
  list: Restaurant[],
  drafts: Draft[] = [],
  onGenerated?: () => Promise<void>,
): Promise<{ uri: string; sheetOpened: boolean }> {
  const csv = buildRestaurantsCsv(list, drafts);
  const stamp = new Date().toISOString().slice(0, 10);
  const uri = `${FileSystem.cacheDirectory}nomiico-export-${stamp}.csv`;
  await FileSystem.writeAsStringAsync(uri, csv, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  await onGenerated?.();
  const sheetOpened = await Sharing.isAvailableAsync();
  if (sheetOpened) {
    await Sharing.shareAsync(uri, {
      mimeType: "text/csv",
      dialogTitle: "お店リストを書き出す",
      UTI: "public.comma-separated-values-text",
    });
  }
  return { uri, sheetOpened };
}
