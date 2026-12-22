import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { ImportResult, ParsedRow } from "@/domain/models";
import { isBundleText, type BackupBundle } from "@/services/backup/bundle";
import {
  exportFullBackup,
  materializeImages,
  parseBackupBundle,
} from "@/services/backup/fullBackup";
import { exportRestaurantsToCsv } from "@/services/csv/exportRestaurants";
import { showProUpsell } from "@/services/entitlement/upsell";
import { refreshVisitQueries } from "@/state/visitQueries";
import {
  detectMapping,
  looksLikeBackup,
  looksLikeTakeout,
  type ImportColumnMapping,
} from "@/services/csv/importFormat";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";

/**
 * データの取り込み・書き出し (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * 取り込み: バックアップから復元(CSV/フルバンドルを自動判別) と Google Takeout追加。
 * 書き出し: 軽量CSVは無料(データの持ち出し＝所有権は守る)、画像込みのフルバックアップはPro。
 */

type Picked =
  | { kind: "backup-csv"; fileName: string; rows: ParsedRow[] }
  | { kind: "backup-full"; fileName: string; bundle: BackupBundle }
  | { kind: "takeout"; fileName: string; rows: ParsedRow[]; mapping: ImportColumnMapping };

const ERR_EMPTY = "empty";
const ERR_NOT_BACKUP = "not-backup";
const ERR_NOT_TAKEOUT = "not-takeout";
const ERR_CORRUPT = "corrupt";

async function pickAndRead(): Promise<{ fileName: string; content: string } | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["text/csv", "text/comma-separated-values", "application/csv", "application/json", "*/*"],
    copyToCacheDirectory: true,
  });
  if (res.canceled) return null;
  const asset = res.assets[0];
  const content = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return { fileName: asset.name ?? "ファイル", content };
}

export default function DataIoScreen() {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;

  const pickMutation = useMutation({
    mutationFn: async (mode: "restore" | "takeout"): Promise<Picked | null> => {
      const file = await pickAndRead();
      if (!file) return null;
      const { fileName, content } = file;

      if (mode === "restore") {
        // フルバックアップ(JSON)か、書き出しCSVかを自動判別する。
        if (isBundleText(content)) {
          const bundle = parseBackupBundle(content);
          if (!bundle) throw new Error(ERR_CORRUPT);
          return { kind: "backup-full", fileName, bundle };
        }
        const rows = await localSqliteRepository.imports.parseCsv(content);
        const headers = rows.length > 0 ? Object.keys(rows[0].raw) : [];
        if (headers.length === 0) throw new Error(ERR_EMPTY);
        if (!looksLikeBackup(headers)) throw new Error(ERR_NOT_BACKUP);
        return { kind: "backup-csv", fileName, rows };
      }

      const rows = await localSqliteRepository.imports.parseCsv(content);
      const headers = rows.length > 0 ? Object.keys(rows[0].raw) : [];
      if (headers.length === 0) throw new Error(ERR_EMPTY);
      if (!looksLikeTakeout(headers)) throw new Error(ERR_NOT_TAKEOUT);
      return { kind: "takeout", fileName, rows, mapping: detectMapping(headers) };
    },
    onSuccess: (next) => {
      if (next) {
        setPicked(next);
        setResult(null);
      }
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "";
      if (message === ERR_CORRUPT) {
        Alert.alert("バックアップを読めません", "ファイルが壊れているか、対応していない形式です。");
      } else if (message === ERR_NOT_BACKUP) {
        Alert.alert(
          "バックアップ形式ではありません",
          "このアプリで書き出したCSVまたはフルバックアップを選んでください。Googleマップ等のCSVは「Google Takeoutから追加」をお使いください。",
        );
      } else if (message === ERR_NOT_TAKEOUT) {
        Alert.alert(
          "取り込める形式が見つかりません",
          "店名またはURLの列があるCSVを選んでください。このアプリのバックアップは「バックアップから復元」をお使いください。",
        );
      } else if (message === ERR_EMPTY) {
        Alert.alert("空のファイルです", "中身のあるファイルを選んでください。");
      } else {
        Alert.alert("読み込めませんでした", "ファイルを確認してもう一度お試しください。");
      }
    },
  });

  const importMutation = useMutation({
    mutationFn: async (): Promise<ImportResult> => {
      if (!picked) throw new Error("no file");
      if (picked.kind === "backup-full") {
        const resolve = await materializeImages(picked.bundle);
        return localSqliteRepository.imports.importFullBackup(picked.bundle, resolve);
      }
      if (picked.kind === "backup-csv") {
        return localSqliteRepository.imports.importBackup(picked.rows);
      }
      return localSqliteRepository.imports.importBatch(picked.rows, picked.mapping);
    },
    onSuccess: (res) => {
      setResult(res);
      setPicked(null);
      // 取り込みは訪問記録を大量に増やす。記録タブのページ境界がずれるため先頭から取り直す。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries();
    },
    onError: () => Alert.alert("取り込みに失敗しました", "もう一度お試しください。"),
  });

  const undoMutation = useMutation({
    mutationFn: () => {
      if (!result) throw new Error("no batch");
      return localSqliteRepository.imports.undoBatch(result.batchId);
    },
    onSuccess: () => {
      setResult(null);
      // 取り消しは取り込んだ店舗と訪問記録をまとめて消す(取り込みと同じくページがずれる)。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries();
    },
  });

  const exportCsvMutation = useMutation({
    mutationFn: async () => {
      // 書き出しは常に全件(いま選んでいるリストに関係なく、docs/specs/lists.md)。
      const all = await localSqliteRepository.restaurants.list({
        includeArchived: true,
        includeVisited: true,
        ignoreActiveList: true,
      });
      if (all.length === 0) throw new Error("empty");
      await exportRestaurantsToCsv(all);
    },
    onError: (e) => alertExportError(e),
  });

  const exportFullMutation = useMutation({
    mutationFn: async () => {
      const [all, visits] = await Promise.all([
        localSqliteRepository.restaurants.list({
          includeArchived: true,
          includeVisited: true,
          ignoreActiveList: true,
        }),
        localSqliteRepository.visits.listRecent(),
      ]);
      if (all.length === 0) throw new Error("empty");
      await exportFullBackup(all, visits);
    },
    onError: (e) => alertExportError(e),
  });

  const requireProThen = (run: () => void) => {
    if (!isPro) {
      showProUpsell("full_backup");
      return;
    }
    run();
  };

  const busy = pickMutation.isPending || importMutation.isPending;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      {/* 復元 */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Ionicons name="refresh-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.cardTitle}>バックアップから復元</Text>
        </View>
        <Text style={styles.help}>
          このアプリで書き出したファイルから復元します。CSV（軽量）とフルバックアップ（画像込み）のどちらも自動で判別します。既にあるお店は重複としてスキップします。
        </Text>
        <Button
          label={pickMutation.isPending ? "読み込み中..." : "バックアップを選ぶ"}
          icon="cloud-download-outline"
          variant="secondary"
          onPress={() => pickMutation.mutate("restore")}
          disabled={busy}
        />
      </View>

      {/* Takeout追加 */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Ionicons name="map-outline" size={20} color={colors.primary} />
          <Text style={styles.cardTitle}>Google Takeoutから追加</Text>
        </View>
        <Text style={styles.help}>
          Google Takeout から書き出した本人の保存リストを、端末内の個人用データとして取り込みます。取り込み時に Google Maps へアクセスしたり、店舗情報を自動取得・補完したりはしません。
        </Text>
        <Button
          label={pickMutation.isPending ? "読み込み中..." : "CSVファイルを選ぶ"}
          icon="document-attach-outline"
          variant="secondary"
          onPress={() => pickMutation.mutate("takeout")}
          disabled={busy}
        />
      </View>

      {/* 取り込みプレビュー(共通) */}
      {picked && (
        <View style={styles.preview}>
          <Text style={styles.previewName} numberOfLines={1}>
            {previewTitle(picked)}
          </Text>
          <Text style={styles.previewMeta}>{previewSummary(picked)}</Text>
          {picked.kind === "takeout" && (
            <>
              <MappingRow label="店名" value={picked.mapping.name} />
              <MappingRow label="URL" value={picked.mapping.url} />
              <MappingRow label="メモ" value={picked.mapping.note} />
            </>
          )}
          <Button
            label={importMutation.isPending ? "取り込み中..." : "取り込む"}
            icon="add-circle-outline"
            onPress={() => importMutation.mutate()}
            disabled={!canImport(picked) || importMutation.isPending}
          />
        </View>
      )}

      {result && (
        <View style={styles.result}>
          <Text style={styles.resultTitle}>取り込み完了</Text>
          <Text style={styles.resultLine}>新規 {result.created} 件</Text>
          {result.addedToList && (
            <Text style={styles.resultLine}>「{result.addedToList}」に追加しました</Text>
          )}
          <Text style={styles.resultLine}>重複スキップ {result.skipped} 件</Text>
          {result.failed > 0 && <Text style={styles.resultLine}>失敗 {result.failed} 件</Text>}
          <Button
            label={undoMutation.isPending ? "取り消し中..." : "この取り込みを取り消す"}
            icon="arrow-undo-outline"
            variant="secondary"
            onPress={() => undoMutation.mutate()}
            disabled={undoMutation.isPending}
          />
        </View>
      )}

      {/* 書き出し */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Ionicons name="cloud-upload-outline" size={20} color={colors.primary} />
          <Text style={styles.cardTitle}>書き出す</Text>
        </View>
        <Text style={styles.help}>
          バックアップや機種変更に。フルバックアップは画像も含むぶんファイルが大きくなります。どちらも「バックアップから復元」で戻せます。
        </Text>
        {!isPro && (
          <View style={styles.proRow}>
            <View style={styles.proBadge}>
              <Ionicons name="star" size={11} color={colors.onPrimary} />
              <Text style={styles.proBadgeText}>Pro</Text>
            </View>
            <Text style={styles.proNote}>画像込みのフルバックアップは Pro の機能です</Text>
          </View>
        )}
        <Button
          label={exportFullMutation.isPending ? "書き出し中..." : "フルバックアップ（画像込み）"}
          icon={isPro ? "images-outline" : "lock-closed-outline"}
          onPress={() => requireProThen(() => exportFullMutation.mutate())}
          disabled={exportFullMutation.isPending || exportCsvMutation.isPending}
        />
        <Button
          label={exportCsvMutation.isPending ? "書き出し中..." : "軽量CSV（画像なし）"}
          icon="document-text-outline"
          variant="secondary"
          onPress={() => exportCsvMutation.mutate()}
          disabled={exportFullMutation.isPending || exportCsvMutation.isPending}
        />
      </View>

      {settingsQuery.isLoading && <ActivityIndicator color={colors.primary} />}

      <Text style={styles.close} onPress={() => router.back()}>
        閉じる
      </Text>
    </ScrollView>
  );
}

function canImport(picked: Picked): boolean {
  if (picked.kind === "backup-full") return picked.bundle.restaurants.length > 0;
  if (picked.kind === "backup-csv") return picked.rows.length > 0;
  return picked.rows.length > 0 && (!!picked.mapping.name || !!picked.mapping.url);
}

function previewTitle(picked: Picked): string {
  const prefix =
    picked.kind === "takeout" ? "追加: " : picked.kind === "backup-full" ? "復元(フル): " : "復元: ";
  return `${prefix}${picked.fileName}`;
}

function previewSummary(picked: Picked): string {
  if (picked.kind === "backup-full") {
    const b = picked.bundle;
    return `${b.restaurants.length} 店舗・訪問 ${b.visits.length} 件・画像 ${Object.keys(b.images).length} 枚`;
  }
  return `${picked.rows.length} 行を読み込みました`;
}

function alertExportError(e: unknown) {
  Alert.alert(
    "書き出せませんでした",
    e instanceof Error && e.message === "empty"
      ? "保存されたお店がありません。"
      : "もう一度お試しください。",
  );
}

function MappingRow({ label, value }: { label: string; value?: string }) {
  return (
    <View style={styles.mapRow}>
      <Text style={styles.mapLabel}>{label}</Text>
      <Ionicons
        name={value ? "arrow-forward" : "remove"}
        size={14}
        color={value ? colors.sub : colors.faint}
      />
      <Text style={[styles.mapValue, !value && styles.mapValueEmpty]} numberOfLines={1}>
        {value ?? "（なし）"}
      </Text>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 16 },
    card: {
      gap: 12,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 16,
    },
    cardHead: { flexDirection: "row", alignItems: "center", gap: 8 },
    cardTitle: { fontSize: 16, fontWeight: "800", color: c.ink, flex: 1 },
    help: { fontSize: 13, lineHeight: 19, color: c.sub },
    preview: {
      gap: 8,
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      padding: 14,
    },
    previewName: { fontSize: 14, fontWeight: "700", color: c.ink },
    previewMeta: { fontSize: 13, color: c.sub },
    mapRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    mapLabel: { fontSize: 13, color: c.sub, width: 44 },
    mapValue: { fontSize: 13, color: c.ink, flex: 1 },
    mapValueEmpty: { color: c.faint },
    result: {
      gap: 6,
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      padding: 14,
    },
    resultTitle: { fontSize: 14, fontWeight: "800", color: c.ink },
    resultLine: { fontSize: 13, color: c.sub },
    proRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    proNote: { flex: 1, fontSize: 12, color: c.sub },
    proBadge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      backgroundColor: c.primary,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 3,
    },
    proBadgeText: { fontSize: 11, fontWeight: "800", color: c.onPrimary },
    close: { textAlign: "center", color: c.sub, fontSize: 15, fontWeight: "600", paddingVertical: 8 },
  }),
);
