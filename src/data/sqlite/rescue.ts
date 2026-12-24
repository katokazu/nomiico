import type { SQLiteDatabase } from "expo-sqlite";

import { escapeFormula, toCsv } from "@/services/csv/csv";
import { EXPORT_HEADERS } from "@/services/csv/exportCsv";

/**
 * 更新に失敗したDBからの読み出し (docs/specs/follow-up/data-protection.md SAFE05)。
 * 表の列は版によって違うので、schema.ts を使わずに、いまある列だけを読む。書き込みはしない。
 */
type Reader = Pick<SQLiteDatabase, "getAllSync">;

export function readRescueInfo(db: Reader): { version: number; restaurants: number } {
  const one = (query: string) => db.getAllSync<{ n: number }>(query)[0]?.n ?? 0;
  return {
    version: one("SELECT count(*) AS n FROM __drizzle_migrations"),
    restaurants: one("SELECT count(*) AS n FROM restaurants"),
  };
}

/** お店の一覧を、「バックアップから復元」で読める軽量CSVにする。ゴミ箱の店は除く。 */
export function buildRescueCsv(db: Reader): { csv: string; count: number } {
  const rows = db
    .getAllSync<Record<string, unknown>>("SELECT * FROM restaurants")
    .filter((row) => !row.deleted_at);
  const labels = (kind: "genre" | "area" | "tag" | "list") => {
    const names = new Map<string, string[]>();
    try {
      for (const row of db.getAllSync<{ id: string; name: string }>(
        `SELECT link.restaurant_id AS id, label.name AS name FROM restaurant_${kind}s AS link
         JOIN ${kind}s AS label ON label.id = link.${kind}_id`,
      )) {
        names.set(row.id, [...(names.get(row.id) ?? []), row.name]);
      }
    } catch {
      // その表がまだ無い版。店の一覧だけでも残す。
    }
    return names;
  };
  const columns: Record<string, (row: Record<string, unknown>) => unknown> = {
    extra_urls: (row) => {
      try {
        const urls: unknown = JSON.parse(String(row.extra_urls ?? "[]"));
        return Array.isArray(urls) ? urls.join("|") : "";
      } catch {
        return "";
      }
    },
  };
  for (const [header, kind] of [
    ["genres", "genre"],
    ["areas", "area"],
    ["tags", "tag"],
    ["lists", "list"],
  ] as const) {
    const names = labels(kind);
    columns[header] = (row) => (names.get(String(row.id)) ?? []).join("|");
  }
  const cells = rows.map((row) =>
    EXPORT_HEADERS.map((header) => {
      const value = columns[header] ? columns[header](row) : row[header];
      return value === null || value === undefined ? "" : escapeFormula(String(value));
    }),
  );
  return { csv: toCsv(EXPORT_HEADERS, cells), count: rows.length };
}
