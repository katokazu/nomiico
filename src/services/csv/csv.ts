/**
 * CSV のパース/シリアライズ (docs/specs/csv-import.md、docs/specs/pro-features.md)。
 * 引用フィールド(カンマ・改行・二重引用符を含む値)に対応する RFC4180 準拠の純関数。
 * I/O を持たないため単体テスト可能で、UI(document-picker/file-system)から切り離す。
 */

/** 先頭の UTF-8 BOM を取り除く。 */
export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * CSV テキストを行×列の二次元配列へ分解する。
 * - ダブルクォートで囲まれたフィールド内のカンマ・改行・"" (エスケープされた ") を扱う。
 * - 改行は CRLF/LF どちらも許容。末尾の空行は無視する。
 */
export function parseCsvRows(text: string): string[][] {
  const input = stripBom(text);
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  let i = 0;

  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (i < input.length) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      pushField();
      i += 1;
      continue;
    }
    if (ch === "\r") {
      // CRLF の \r は読み飛ばし、\n 側で行を確定する。
      i += 1;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  // 最終フィールド/行を確定(末尾に改行が無いケース)。
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  // 完全に空の行(全セルが空文字)は落とす。
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/**
 * ヘッダ付き CSV を { headers, rows(ヘッダ名→値) } に分解する。
 * 重複ヘッダは後勝ち。ヘッダに満たない列は空文字で補完する。
 */
export function parseCsvWithHeader(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const matrix = parseCsvRows(text);
  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }
  const headers = matrix[0].map((h) => h.trim());
  const rows = matrix.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = cells[index] ?? "";
    });
    return record;
  });
  return { headers, rows };
}

/** 単一セルを CSV エスケープ(必要時のみ引用符で囲む)。 */
function escapeCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * ヘッダ+行を CSV 文字列へ。改行は CRLF、既定で UTF-8 BOM を付ける
 * (Excel など日本語環境での文字化け回避)。
 */
export function toCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][],
  options: { bom?: boolean } = {},
): string {
  const lines = [headers, ...rows].map((cells) =>
    cells.map((cell) => escapeCell(cell == null ? "" : String(cell))).join(","),
  );
  const body = lines.join("\r\n");
  return options.bom === false ? body : `﻿${body}`;
}

/**
 * 表計算ソフトで開いたときに数式として実行されうる値(= + - @ とその全角、タブ・改行で始まるもの)を無害化する。
 * メモには外部アプリから共有された文章も入るため、書き出しでは必ず通す。
 * 先頭に ' を足し、復元では unescapeFormula で1つだけ外す(元から ' で始まる値も往復する)。
 */
export function escapeFormula(value: string): string {
  return /^'*[=+\-@\t\r\n＝＋－＠]/.test(value) ? `'${value}` : value;
}

export function unescapeFormula(value: string): string {
  return /^'+[=+\-@\t\r\n＝＋－＠]/.test(value) ? value.slice(1) : value;
}
