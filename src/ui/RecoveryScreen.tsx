import * as Clipboard from "expo-clipboard";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { useMemo, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { BootstrapError, type BootstrapStep } from "@/data/sqlite/bootstrap";
import { openDatabase } from "@/data/sqlite/client";
import { buildRescueCsv, readRescueInfo } from "@/data/sqlite/rescue";
import { appEnvironment, EXPECTED_SCHEMA_VERSION } from "@/services/diagnostics/collect";
import { Button } from "@/ui/Button";
import { cardSurface, radii, themedStyles } from "@/ui/theme";

const STEP_LABELS: Record<BootstrapStep, string> = {
  open: "データを開く",
  migrate: "データの更新",
  owner: "利用者の確認",
  prepare: "データの準備",
};

/** 例外の文には保存した値が入ることがあるので、決まった語だけを拾う。 */
function errorKind(error: unknown): string {
  let text = "";
  for (let current = error, depth = 0; current instanceof Error && depth < 4; depth += 1) {
    text += ` ${current.message}`;
    current = current instanceof BootstrapError ? current.original : current.cause;
  }
  const found = text.match(
    /SQLITE_[A-Z_]+|disk (?:is )?full|malformed|not a database|no such (?:table|column)|duplicate column|constraint|database is locked|readonly|unable to open/i,
  );
  return found?.[0] ?? "分類できないエラー";
}

/**
 * データを開けない・更新できないときの画面 (docs/specs/follow-up/data-protection.md SAFE05)。
 * データを消す操作は置かない。DBと画像はそのまま残っている。
 */
export function RecoveryScreen({
  error,
  retrying,
  onRetry,
}: {
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const info = useMemo(() => {
    try {
      return readRescueInfo(openDatabase());
    } catch {
      return null;
    }
  }, []);
  const { appVersion, platform } = appEnvironment();
  const step = error instanceof BootstrapError ? STEP_LABELS[error.step] : "起動の準備";
  const report = [
    "nomiico 起動の問題",
    `アプリの版：${appVersion}（${platform}）`,
    `止まったところ：${step}`,
    `種類：${errorKind(error)}`,
    `データの版：${info ? `${info.version} / ${EXPECTED_SCHEMA_VERSION}` : "読めません"}`,
    `お店の件数：${info ? info.restaurants : "読めません"}`,
  ].join("\n");

  const rescue = async () => {
    setBusy(true);
    try {
      const { csv, count } = buildRescueCsv(openDatabase());
      const uri = `${FileSystem.cacheDirectory}nomiico-rescue.csv`;
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
      if (!(await Sharing.isAvailableAsync())) throw new Error("sharing unavailable");
      await Sharing.shareAsync(uri, {
        mimeType: "text/csv",
        dialogTitle: `お店${count}件を退避する`,
        UTI: "public.comma-separated-values-text",
      });
    } catch {
      Alert.alert(
        "退避できませんでした",
        "データを読み出せませんでした。端末の中のデータはそのまま残っています。",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        データを開けませんでした
      </Text>
      <Text style={styles.body}>
        保存したお店・記録・写真は消えていません。このアプリを削除すると失われるので、削除せずに次の順でお試しください。
      </Text>
      <Text style={styles.body}>
        1. もう一度試す{"\n"}2. 端末の空き容量を増やし、端末を再起動する{"\n"}3.
        アプリを最新の版にする
      </Text>
      <Button
        label={retrying ? "試しています..." : "もう一度試す"}
        icon="refresh"
        onPress={onRetry}
        disabled={retrying || busy}
      />
      <View style={styles.card}>
        <Text style={styles.label}>お店の一覧を退避する</Text>
        <Text style={styles.note}>
          読み出せる範囲で、お店の一覧を軽量CSVにします。お店の名前やメモが入ります。行った記録と写真は入りません。あとで「バックアップから復元」で戻せます。
        </Text>
        <Button
          label={busy ? "用意しています..." : "CSVで退避する"}
          icon="document-text-outline"
          variant="secondary"
          onPress={() => void rescue()}
          disabled={busy || retrying || !info}
        />
      </View>
      <View style={styles.card}>
        <Text style={styles.label}>診断</Text>
        <Text style={styles.note}>お店の名前や写真は入っていません。</Text>
        <Text style={styles.report} selectable>
          {report}
        </Text>
        <Button
          label="診断をコピーする"
          icon="copy-outline"
          variant="secondary"
          onPress={() =>
            void Clipboard.setStringAsync(report)
              .then(() => Alert.alert("コピーしました"))
              .catch(() => Alert.alert("コピーできませんでした"))
          }
        />
      </View>
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    container: { padding: 24, paddingTop: 72, paddingBottom: 48, gap: 16 },
    title: { fontSize: 22, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, lineHeight: 22, color: c.body },
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 10 },
    label: { fontSize: 15, fontWeight: "700", color: c.ink },
    note: { fontSize: 13, lineHeight: 19, color: c.sub },
    report: {
      fontSize: 12,
      lineHeight: 18,
      color: c.body,
      backgroundColor: c.surfaceAlt,
      borderRadius: radii.sm,
      padding: 10,
    },
  }),
);
