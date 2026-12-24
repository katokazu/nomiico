import type { DataCounts, ExportRecord } from "@/domain/models";
import { formatBytes } from "@/services/media/unusedImages";

/**
 * アプリ内診断の組み立て (docs/specs/follow-up/data-protection.md SAFE06)。
 * 店名・メモ・URL・端末のパス・所有者IDは受け取らず、件数と版と状態だけを扱う。
 * そのまま人に渡せる文面(buildDiagnosticsText)にも、これ以外のものは入らない。
 */
export type DiagnosticStatus = "ok" | "attention" | "unknown";

export interface DiagnosticItem {
  key: string;
  label: string;
  status: DiagnosticStatus;
  value: string;
  /** 要確認・確認不可のときの対処。 */
  advice?: string;
  /** 対処できる画面。 */
  action?: "missing-images" | "data-io" | "notification-settings" | "trash";
}

/** 取れなかった項目は undefined にして渡す(確認不可になる)。 */
export interface DiagnosticsInput {
  appVersion: string;
  platform: string;
  schema?: { applied: number; expected: number };
  healthy?: boolean;
  counts?: DataCounts;
  images?: { count: number; bytes: number; broken: number };
  freeBytes?: number;
  notifications?: { enabled: boolean; permission: string; scheduled: number };
  exports?: { csv?: ExportRecord; full?: ExportRecord };
  startup?: { databaseReady?: number; usable?: number };
  lowSpaceBytes: number;
}

export function buildDiagnostics(input: DiagnosticsInput): DiagnosticItem[] {
  const { schema, healthy, counts, images, freeBytes, notifications, exports, startup } = input;
  const unknown = (key: string, label: string): DiagnosticItem => ({
    key,
    label,
    status: "unknown",
    value: "確認できませんでした",
    advice: "アプリを開き直してから、もう一度検査してください",
  });
  const items: DiagnosticItem[] = [
    {
      key: "app",
      label: "アプリの版",
      status: "ok",
      value: `${input.appVersion}（${input.platform}）`,
    },
  ];

  if (!schema) items.push(unknown("schema", "データの版"));
  else {
    const newer = schema.applied > schema.expected;
    items.push({
      key: "schema",
      label: "データの版",
      status: schema.applied === schema.expected ? "ok" : "attention",
      value: `${schema.applied} / ${schema.expected}`,
      advice: newer
        ? "新しい版のアプリで使ったデータです。アプリを最新にしてください"
        : schema.applied < schema.expected
          ? "更新が終わっていません。アプリを開き直してください"
          : undefined,
    });
  }

  if (healthy === undefined) items.push(unknown("health", "データの読み込み"));
  else {
    items.push({
      key: "health",
      label: "データの読み込み",
      status: healthy ? "ok" : "attention",
      value: healthy ? "問題ありません" : "一部に問題があります",
      advice: healthy ? undefined : "先に書き出して控えを残してから、お問い合わせください",
      action: healthy ? undefined : "data-io",
    });
  }

  if (!counts) items.push(unknown("counts", "件数"));
  else {
    items.push({
      key: "counts",
      label: "件数",
      status: "ok",
      value: `お店${counts.restaurants}・記録${counts.visits}・あとで整理${counts.drafts}・ゴミ箱${counts.trash}`,
    });
  }

  if (!images) items.push(unknown("images", "写真"));
  else {
    items.push({
      key: "images",
      label: "写真",
      status: images.broken > 0 ? "attention" : "ok",
      value: `${images.count}枚・${formatBytes(images.bytes)}${images.broken > 0 ? `・表示できない写真${images.broken}枚` : ""}`,
      advice: images.broken > 0 ? "該当する記録を開いて、写真を選び直せます" : undefined,
      action: images.broken > 0 ? "missing-images" : undefined,
    });
  }

  if (freeBytes === undefined) items.push(unknown("space", "端末の空き容量"));
  else {
    const low = freeBytes < input.lowSpaceBytes;
    items.push({
      key: "space",
      label: "端末の空き容量",
      status: low ? "attention" : "ok",
      value: formatBytes(freeBytes),
      advice: low
        ? "保存や書き出しに失敗することがあります。不要なデータを減らしてください"
        : undefined,
    });
  }

  if (!notifications) items.push(unknown("notifications", "通知"));
  else {
    const blocked = notifications.enabled && notifications.permission === "denied";
    items.push({
      key: "notifications",
      label: "通知",
      status: blocked ? "attention" : "ok",
      value: `アプリの設定：${notifications.enabled ? "オン" : "オフ"}・端末の許可：${
        { granted: "あり", denied: "なし" }[notifications.permission] ?? "未確認"
      }・予定${notifications.scheduled}件`,
      advice: blocked ? "端末の設定で通知を許可すると届きます" : undefined,
      action: blocked ? "notification-settings" : undefined,
    });
  }

  if (!exports) items.push(unknown("export", "書き出し"));
  else {
    const describe = (record?: ExportRecord) =>
      record
        ? `${record.generatedAt.slice(0, 10)}${record.sheetOpenedAt ? "" : "（ファイル作成のみ）"}`
        : "なし";
    const none = !exports.csv && !exports.full;
    items.push({
      key: "export",
      label: "直近の書き出し",
      status: none ? "attention" : "ok",
      value: `フル：${describe(exports.full)}・軽量CSV：${describe(exports.csv)}`,
      advice: none ? "機種変更や故障に備えて、一度書き出しておくと安心です" : undefined,
      action: none ? "data-io" : undefined,
    });
  }

  if (startup?.usable !== undefined) {
    items.push({
      key: "startup",
      label: "この起動にかかった時間",
      status: "ok",
      value: `データの準備${startup.databaseReady ?? "-"}ミリ秒・操作できるまで${startup.usable}ミリ秒`,
    });
  }
  return items;
}

const STATUS_LABELS: Record<DiagnosticStatus, string> = {
  ok: "正常",
  attention: "要確認",
  unknown: "確認不可",
};

export function statusLabel(status: DiagnosticStatus): string {
  return STATUS_LABELS[status];
}

export function buildDiagnosticsText(items: DiagnosticItem[]): string {
  return [
    "nomiico 診断",
    ...items.map((item) => `[${STATUS_LABELS[item.status]}] ${item.label}：${item.value}`),
  ].join("\n");
}
