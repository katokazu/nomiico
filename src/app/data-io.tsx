import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { ImportResult, ParsedRow } from "@/domain/models";
import { exportRestaurantsToCsv } from "@/services/csv/exportRestaurants";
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
 * 取り込み入口は2種類(バックアップ復元 / Takeout追加)、書き出し(Pro)。
 */

type ImportKind = "backup" | "takeout";

type Picked =
  | { kind: "backup"; fileName: string; rows: ParsedRow[] }
  | { kind: "takeout"; fileName: string; rows: ParsedRow[]; mapping: ImportColumnMapping };

// フォーマット不一致を利用者向けメッセージに変換するための識別コード。
const ERR_EMPTY = "empty";
const ERR_NOT_BACKUP = "not-backup";
const ERR_NOT_TAKEOUT = "not-takeout";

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
    mutationFn: async (kind: ImportKind): Promise<Picked | null> => {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["text/csv", "text/comma-separated-values", "application/csv", "*/*"],
        copyToCacheDirectory: true,
      });
      if (res.canceled) return null;
      const asset = res.assets[0];
      const content = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const rows = await localSqliteRepository.imports.parseCsv(content);
      const headers = rows.length > 0 ? Object.keys(rows[0].raw) : [];
      if (headers.length === 0) throw new Error(ERR_EMPTY);

      const fileName = asset.name ?? "CSV";
      if (kind === "backup") {
        if (!looksLikeBackup(headers)) throw new Error(ERR_NOT_BACKUP);
        return { kind, fileName, rows };
      }
      if (!looksLikeTakeout(headers)) throw new Error(ERR_NOT_TAKEOUT);
      return { kind, fileName, rows, mapping: detectMapping(headers) };
    },
    onSuccess: (next) => {
      if (next) {
        setPicked(next);
        setResult(null);
      }
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : "";
      if (message === ERR_NOT_BACKUP) {
        Alert.alert(
          "バックアップ形式ではありません",
          "このアプリで書き出したCSVを選んでください。Googleマップ等のCSVは「Google Takeoutから追加」をお使いください。",
        );
      } else if (message === ERR_NOT_TAKEOUT) {
        Alert.alert(
          "取り込める形式が見つかりません",
          "店名またはURLの列があるCSVを選んでください。このアプリのバックアップCSVは「バックアップから復元」をお使いください。",
        );
      } else if (message === ERR_EMPTY) {
        Alert.alert("空のファイルです", "中身のあるCSVファイルを選んでください。");
      } else {
        Alert.alert("読み込めませんでした", "CSVファイルを確認してもう一度お試しください。");
      }
    },
  });

  const importMutation = useMutation({
    mutationFn: () => {
      if (!picked) throw new Error("no file");
      return picked.kind === "backup"
        ? localSqliteRepository.imports.importBackup(picked.rows)
        : localSqliteRepository.imports.importBatch(picked.rows, picked.mapping);
    },
    onSuccess: (res) => {
      setResult(res);
      setPicked(null);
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
      queryClient.invalidateQueries();
    },
  });

  const exportMutation = useMutation({
    mutationFn: async () => {
      const all = await localSqliteRepository.restaurants.list({
        includeArchived: true,
        includeVisited: true,
      });
      if (all.length === 0) throw new Error("empty");
      await exportRestaurantsToCsv(all);
    },
    onError: (e) =>
      Alert.alert(
        "書き出せませんでした",
        e instanceof Error && e.message === "empty"
          ? "保存されたお店がありません。"
          : "もう一度お試しください。",
      ),
  });

  const onExport = () => {
    if (!isPro) {
      Alert.alert(
        "CSV書き出しは Pro の機能です",
        "お店リストのバックアップ・移行に使えます。（現在は設定画面の「Pro（テスト）」をオンにすると試せます）",
      );
      return;
    }
    exportMutation.mutate();
  };

  const busy = pickMutation.isPending || importMutation.isPending;
  const canImport =
    picked !== null &&
    picked.rows.length > 0 &&
    (picked.kind === "backup" || !!picked.mapping.name || !!picked.mapping.url);

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      {/* 復元 */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Ionicons name="refresh-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.cardTitle}>バックアップから復元</Text>
        </View>
        <Text style={styles.help}>
          このアプリで書き出したCSVから、評価・殿堂入り・訪問状況・ジャンル/エリア/タグまで含めて復元します。既にあるお店は重複としてスキップします。
        </Text>
        <Button
          label={pickMutation.isPending ? "読み込み中..." : "バックアップCSVを選ぶ"}
          icon="cloud-download-outline"
          variant="secondary"
          onPress={() => pickMutation.mutate("backup")}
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
          Googleマップ等でエクスポートしたCSVからお店を追加します。取り込めるのは店名・URL・メモのみです（評価やタグは付きません）。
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
            {picked.kind === "backup" ? "復元: " : "追加: "}
            {picked.fileName}
          </Text>
          <Text style={styles.previewMeta}>{picked.rows.length} 行を読み込みました</Text>
          {picked.kind === "takeout" && (
            <>
              <MappingRow label="店名" value={picked.mapping.name} />
              <MappingRow label="URL" value={picked.mapping.url} />
              <MappingRow label="メモ" value={picked.mapping.note} />
            </>
          )}
          <Button
            label={importMutation.isPending ? "取り込み中..." : `${picked.rows.length}件を取り込む`}
            icon="add-circle-outline"
            onPress={() => importMutation.mutate()}
            disabled={!canImport || importMutation.isPending}
          />
        </View>
      )}

      {result && (
        <View style={styles.result}>
          <Text style={styles.resultTitle}>取り込み完了</Text>
          <Text style={styles.resultLine}>新規 {result.created} 件</Text>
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
          <Text style={styles.cardTitle}>CSVに書き出す</Text>
          {!isPro && (
            <View style={styles.proBadge}>
              <Ionicons name="star" size={11} color={colors.onPrimary} />
              <Text style={styles.proBadgeText}>Pro</Text>
            </View>
          )}
        </View>
        <Text style={styles.help}>
          保存したお店をすべてCSVに書き出します。バックアップや機種変更に。書き出したCSVは「バックアップから復元」で丸ごと戻せます。
        </Text>
        <Button
          label={exportMutation.isPending ? "書き出し中..." : "お店リストを書き出す"}
          icon={isPro ? "share-outline" : "lock-closed-outline"}
          onPress={onExport}
          disabled={exportMutation.isPending}
        />
      </View>

      {settingsQuery.isLoading && <ActivityIndicator color={colors.primary} />}

      <Text style={styles.close} onPress={() => router.back()}>
        閉じる
      </Text>
    </ScrollView>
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
