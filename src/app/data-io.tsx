import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { ExportRecord, ImportPreview, ImportResult, ParsedRow } from "@/domain/models";
import {
  isBundleText,
  validateBundle,
  type BackupBundle,
  type BundleIssues,
} from "@/services/backup/bundle";
import { NotEnoughSpaceError } from "@/services/backup/freeSpace";
import { exportFullBackup } from "@/services/backup/fullBackup";
import { restoreFullBackup } from "@/services/backup/restore";
import { checkBackupCsv } from "@/services/csv/checkCsv";
import { countImageOnlyDrafts } from "@/services/csv/exportCsv";
import { exportRestaurantsToCsv } from "@/services/csv/exportRestaurants";
import { showProUpsell } from "@/services/entitlement/upsell";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import {
  detectMapping,
  looksLikeTakeout,
  type ImportColumnMapping,
} from "@/services/csv/importFormat";
import { Button } from "@/ui/Button";
import { formatDate } from "@/ui/dateLabels";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useListContext } from "@/ui/useListContext";

/**
 * データの取り込み・書き出し (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * 取り込み: バックアップから復元(CSV/フルバンドルを自動判別) と Google Takeout追加。
 * 書き出し: 軽量CSVは無料(データの持ち出し＝所有権は守る)、画像込みのフルバックアップはPro。
 */

type Picked =
  | {
      kind: "backup-csv";
      fileName: string;
      rows: ParsedRow[];
      unevenRows: number;
      preview: ImportPreview;
    }
  | {
      kind: "backup-full";
      fileName: string;
      bundle: BackupBundle;
      issues: BundleIssues;
      preview: ImportPreview;
    }
  | { kind: "takeout"; fileName: string; rows: ParsedRow[]; mapping: ImportColumnMapping };

const ERR_EMPTY = "empty";
const ERR_NOT_BACKUP = "not-backup";
const ERR_NOT_TAKEOUT = "not-takeout";
const ERR_CORRUPT = "corrupt";
const ERR_UNSUPPORTED = "unsupported";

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

  const { activeList } = useListContext();
  const preferences = usePreferences();
  const setPreference = useSetPreference();

  const pickMutation = useSingleMutation<Picked | null, "restore" | "takeout">({
    mutationFn: async (mode) => {
      const file = await pickAndRead();
      if (!file) return null;
      const { fileName, content } = file;

      if (mode === "restore") {
        // フルバックアップ(JSON)か、書き出しCSVかを自動判別する。
        if (isBundleText(content)) {
          const checked = validateBundle(content);
          if (!checked.ok) {
            throw new Error(checked.error === "unsupported" ? ERR_UNSUPPORTED : ERR_CORRUPT);
          }
          const { bundle, issues } = checked;
          const preview = await localSqliteRepository.imports.previewFullBackup(bundle);
          return { kind: "backup-full", fileName, bundle, issues, preview };
        }
        const checked = checkBackupCsv(content);
        if (!checked.ok) {
          throw new Error(
            { empty: ERR_EMPTY, "not-backup": ERR_NOT_BACKUP }[checked.error as string] ??
              ERR_CORRUPT,
          );
        }
        const rows = await localSqliteRepository.imports.parseCsv(content);
        const preview = await localSqliteRepository.imports.previewBackup(rows);
        return { kind: "backup-csv", fileName, rows, unevenRows: checked.unevenRows, preview };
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
        Alert.alert(
          "バックアップを読めません",
          "ファイルが壊れているか、途中で切れています。端末のデータは変わっていません。書き出し直したファイルか、別のバックアップをお試しください。",
        );
      } else if (message === ERR_UNSUPPORTED) {
        Alert.alert(
          "新しい版のバックアップです",
          "このアプリより新しい版で書き出されたファイルです。アプリを更新してからお試しください。端末のデータは変わっていません。",
        );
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

  const importMutation = useSingleMutation({
    mutationFn: async (): Promise<ImportResult> => {
      if (!picked) throw new Error("no file");
      if (picked.kind === "backup-full") {
        return restoreFullBackup(picked.bundle, localSqliteRepository);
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
    onError: (error) =>
      error instanceof NotEnoughSpaceError
        ? alertNoSpace("取り込みを中止しました")
        : Alert.alert(
            "取り込みに失敗しました",
            "端末のデータは取り込み前のままです。もう一度お試しください。",
          ),
  });

  const undoMutation = useSingleMutation({
    mutationFn: () => {
      if (!result) throw new Error("no batch");
      return localSqliteRepository.imports.undoBatch(result.batchId);
    },
    onSuccess: () => {
      const drafts = result?.drafts?.created ?? 0;
      showToast(
        `取り込みを取り消しました（お店${result?.created ?? 0}件${drafts > 0 ? `・あとで整理${drafts}件` : ""}）`,
      );
      setResult(null);
      // 取り消しは取り込んだ店舗と訪問記録をまとめて消す(取り込みと同じくページがずれる)。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries();
    },
    onError: () =>
      Alert.alert("取り消せませんでした", "取り込んだお店はそのまま残っています。"),
  });

  /** ファイルを作れた時刻と、共有画面を開いた時刻を分けて控える (docs/specs/choice-and-visit.md U9)。 */
  const recorder = (key: "csvExport" | "fullExport") => {
    let generatedAt = "";
    return {
      generated: async () => {
        generatedAt = new Date().toISOString();
        await setPreference(key, { generatedAt });
      },
      finished: async (sheetOpened: boolean) => {
        if (sheetOpened) {
          await setPreference(key, { generatedAt, sheetOpenedAt: new Date().toISOString() });
        } else {
          Alert.alert(
            "共有画面を開けませんでした",
            "ファイルは作れましたが、この端末では保存先を選べません。",
          );
        }
      },
    };
  };

  const exportCsvMutation = useSingleMutation({
    mutationFn: async () => {
      // 書き出しは常に全件(いま選んでいるリストに関係なく、docs/specs/lists.md)。
      const [all, drafts] = await Promise.all([
        localSqliteRepository.restaurants.list({
          includeArchived: true,
          includeVisited: true,
          ignoreActiveList: true,
        }),
        localSqliteRepository.drafts.list(),
      ]);
      const skipped = countImageOnlyDrafts(drafts);
      if (all.length + drafts.length - skipped === 0) throw new Error("empty");
      if (skipped > 0 && !(await confirmImageOnlyDrafts(skipped))) return;
      const record = recorder("csvExport");
      const { sheetOpened } = await exportRestaurantsToCsv(all, drafts, record.generated);
      await record.finished(sheetOpened);
    },
    onError: (e) => alertExportError(e),
  });

  const exportFullMutation = useSingleMutation({
    mutationFn: async () => {
      const [all, visits, drafts] = await Promise.all([
        localSqliteRepository.restaurants.list({
          includeArchived: true,
          includeVisited: true,
          ignoreActiveList: true,
        }),
        localSqliteRepository.visits.listRecent(),
        localSqliteRepository.drafts.list(),
      ]);
      if (all.length + drafts.length === 0) throw new Error("empty");
      const record = recorder("fullExport");
      const { missingImages, sheetOpened } = await exportFullBackup(
        all,
        visits,
        drafts,
        {
          pinTypes: await localSqliteRepository.pins.listTypes(),
          decisions: await localSqliteRepository.setup.exportDecisions(),
          setup: await localSqliteRepository.setup.exportSetup(),
        },
        record.generated,
      );
      await record.finished(sheetOpened);
      if (missingImages > 0) {
        Alert.alert(
          "含められなかった画像があります",
          `${missingImages}枚の画像は端末に見つからず、バックアップに入っていません。お店や記録の文字は入っています。`,
        );
      }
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
          {previewLines(picked).map((line) => (
            <Text key={line} style={styles.previewMeta}>
              {line}
            </Text>
          ))}
          {picked.kind === "takeout" && (
            <>
              <MappingRow label="店名" value={picked.mapping.name} />
              <MappingRow label="URL" value={picked.mapping.url} />
              <MappingRow label="メモ" value={picked.mapping.note} />
            </>
          )}
          <Button
            label={
              importMutation.isPending
                ? "取り込み中..."
                : picked.kind === "takeout"
                  ? "取り込む"
                  : canImport(picked)
                    ? "この内容で復元する"
                    : "追加するものがありません"
            }
            icon="add-circle-outline"
            onPress={() => importMutation.mutate()}
            disabled={!canImport(picked) || importMutation.isPending}
          />
          <Button
            label="キャンセル"
            variant="secondary"
            onPress={() => setPicked(null)}
            disabled={importMutation.isPending}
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
          {!!result.inTrash && (
            <>
              <Text style={styles.resultLine}>
                ゴミ箱にあるため追加しなかったお店 {result.inTrash} 件
              </Text>
              <Button
                label="ゴミ箱を開く"
                icon="trash-outline"
                variant="secondary"
                onPress={() => router.push("/trash")}
              />
            </>
          )}
          {result.drafts && (
            <Text style={styles.resultLine}>
              あとで整理 新規{result.drafts.created}件・重複スキップ{result.drafts.skipped}件
              {result.drafts.conflicts > 0
                ? `・端末側を優先${result.drafts.conflicts}件`
                : ""}
            </Text>
          )}
          {(result.missingImages ?? 0) > 0 && (
            <Text style={styles.resultLine}>戻せなかった画像 {result.missingImages} 枚</Text>
          )}
          {!!result.decisions && (
            <Text style={styles.resultLine}>決めた履歴 {result.decisions} 件</Text>
          )}
          {!!result.addedSettings && (
            <Text style={styles.resultLine}>
              リストや条件などの設定 {result.addedSettings} 件（取り込みを取り消しても残ります）
            </Text>
          )}
          {!!activeList?.smart && result.created > 0 && (
            <Text style={styles.resultLine}>
              いまは「{activeList.name}」を表示中です。条件に合うお店だけが一覧に出ます
            </Text>
          )}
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
          バックアップや機種変更に。フルバックアップはお店・行った記録・画像と、決めた履歴・リスト・条件などの設定をまとめて残します（ファイルは大きめ）。軽量CSVはお店の情報とあとで整理の文字だけで、行った記録と画像は入りません。どちらも「バックアップから復元」で戻せます。ゴミ箱の中身は入りません。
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
          label={exportCsvMutation.isPending ? "書き出し中..." : "軽量CSV（記録・画像なし）"}
          icon="document-text-outline"
          variant="secondary"
          onPress={() => exportCsvMutation.mutate()}
          disabled={exportFullMutation.isPending || exportCsvMutation.isPending}
        />
        <LastExport label="フルバックアップ" record={preferences?.fullExport} />
        <LastExport label="軽量CSV" record={preferences?.csvExport} />
        <Text style={styles.proNote}>
          保存先に届いたかどうかは、このアプリからは確かめられません。書き出したあとに保存先を開いて確認してください。
        </Text>
      </View>

      {settingsQuery.isLoading && <ActivityIndicator color={colors.primary} />}

      <Text style={styles.close} onPress={() => router.back()}>
        閉じる
      </Text>
    </ScrollView>
  );
}

function canImport(picked: Picked): boolean {
  if (picked.kind !== "takeout") {
    const { restaurants, drafts } = picked.preview;
    // お店がすべて登録済みでも、リストや条件だけを戻せる。
    const setup = picked.kind === "backup-full" && !!picked.bundle.setup;
    return restaurants.toCreate + drafts.toCreate > 0 || setup;
  }
  return picked.rows.length > 0 && (!!picked.mapping.name || !!picked.mapping.url);
}

function previewTitle(picked: Picked): string {
  const prefix =
    picked.kind === "takeout" ? "追加: " : picked.kind === "backup-full" ? "復元(フル): " : "復元: ";
  return `${prefix}${picked.fileName}`;
}

/** 確定する前に、何が増えて何が戻らないかを見せる (docs/specs/follow-up/data-protection.md SAFE03)。 */
function previewLines(picked: Picked): string[] {
  if (picked.kind === "takeout") return [`お店 ${picked.rows.length} 件を読み込みました`];
  const { restaurants, visits, drafts, images } = picked.preview;
  const lines: (string | false)[] = [
    `お店：${restaurants.total}件のうち${restaurants.toCreate}件を追加`,
    restaurants.duplicate > 0 && `　登録済み・店名なしで追加しない：${restaurants.duplicate}件`,
    restaurants.inTrash > 0 &&
      `　ゴミ箱に同じお店があり追加しない：${restaurants.inTrash}件（ゴミ箱から戻せます）`,
    restaurants.failed > 0 && `　読めなかった行：${restaurants.failed}件`,
    drafts.total > 0 &&
      `あとで整理：${drafts.total}件のうち${drafts.toCreate}件を追加${
        drafts.conflicts > 0 ? `（端末側を優先${drafts.conflicts}件）` : ""
      }`,
  ];
  if (picked.kind === "backup-csv") {
    return [
      "軽量CSV",
      ...lines,
      picked.unevenRows > 0 &&
        `列の数が合わない行が${picked.unevenRows}件あります。足りない項目は未設定になります`,
      "行った記録と写真は、このファイルに入っていないため戻りません",
    ].filter((line) => line !== false);
  }
  const { issues, bundle } = picked;
  return [
    `フルバックアップ${bundle.exportedAt ? `（${formatDate(bundle.exportedAt)}に書き出し）` : ""}`,
    ...lines,
    `行った記録：${visits.total}件のうち${visits.toCreate}件を追加`,
    `写真：${images.ids.length}枚を追加`,
    images.missing + issues.brokenImages > 0 &&
      `　戻せない写真：${images.missing + issues.brokenImages}枚（お店や記録の文字は戻ります）`,
    issues.namelessRestaurants + issues.invalidVisits + issues.invalidDrafts > 0 &&
      `読めないため戻らないもの：お店${issues.namelessRestaurants}件・記録${issues.invalidVisits}件・あとで整理${issues.invalidDrafts}件`,
    !!picked.preview.decisions?.total &&
      `決めた履歴：${picked.preview.decisions.total}件のうち${picked.preview.decisions.toCreate}件を追加`,
    !!bundle.setup &&
      "リスト・お気に入り条件・ショートカット・登録テンプレート・表示の設定：この端末にないものだけを追加",
    "通知・ロックなど端末ごとの設定、検索の履歴、閲覧履歴は戻りません",
  ].filter((line) => line !== false);
}

function alertNoSpace(title: string) {
  Alert.alert(
    title,
    "端末の空き容量が足りません。不要なデータを減らしてからお試しください。保存済みのお店や写真は変わっていません。",
  );
}

function alertExportError(e: unknown) {
  if (e instanceof NotEnoughSpaceError) {
    alertNoSpace("書き出せませんでした");
    return;
  }
  Alert.alert(
    "書き出せませんでした",
    e instanceof Error && e.message === "empty"
      ? "保存されたお店がありません。"
      : "もう一度お試しください。",
  );
}

/** 画像だけの下書きはCSVに入らない。気付かずに失わないよう、先に知らせる (docs/specs/drafts.md D4)。 */
function confirmImageOnlyDrafts(count: number): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      "CSVに入らない下書きがあります",
      `「あとで整理」のうち、写真だけの${count}件はCSVに含められません。写真も残すにはフルバックアップを使ってください。`,
      [
        { text: "キャンセル", style: "cancel", onPress: () => resolve(false) },
        { text: "除いて書き出す", onPress: () => resolve(true) },
      ],
      { onDismiss: () => resolve(false) },
    ),
  );
}

function LastExport({ label, record }: { label: string; record?: ExportRecord }) {
  const at = record && new Date(record.generatedAt);
  return (
    <Text style={styles.resultLine}>
      {label}の最終書き出し：
      {at
        ? `${formatDate(record.generatedAt)} ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}${
            record.sheetOpenedAt ? "" : "（ファイル作成のみ）"
          }`
        : "まだありません"}
    </Text>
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
