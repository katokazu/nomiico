import { parseCsvRows } from "./csv";
import { looksLikeBackup } from "./importFormat";

/** 軽量CSVの検証結果 (docs/specs/follow-up/data-protection.md SAFE02)。 */
export type CsvCheck =
  | {
      ok: true;
      /** 列の数がヘッダと合わない行。足りない項目は既定値で読む。 */
      unevenRows: number;
    }
  | { ok: false; error: "empty" | "truncated" | "duplicate-header" | "not-backup" };

export function checkBackupCsv(text: string): CsvCheck {
  // 引用符が閉じないまま終わるのは、ファイルが途中で切れているとき。最後の店に残り全部が混ざる。
  if ((text.match(/"/g)?.length ?? 0) % 2 === 1) return { ok: false, error: "truncated" };
  const [header, ...rows] = parseCsvRows(text);
  if (!header) return { ok: false, error: "empty" };
  const names = header.map((name) => name.trim().toLowerCase());
  if (!looksLikeBackup(names)) return { ok: false, error: "not-backup" };
  if (new Set(names).size !== names.length) return { ok: false, error: "duplicate-header" };
  if (rows.length === 0) return { ok: false, error: "empty" };
  return { ok: true, unevenRows: rows.filter((row) => row.length !== header.length).length };
}
