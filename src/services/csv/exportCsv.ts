import { hasDraftContent, withoutPhotos } from "@/domain/draft";
import type { Draft, Restaurant } from "@/domain/models";
import { toPinRecords } from "@/domain/pins";

import { escapeFormula, toCsv } from "./csv";

/**
 * 保存済み店舗 → CSV 文字列の純関数 (docs/specs/pro-features.md #Pro)。
 * ネイティブ依存を持たないため単体テスト可能。ファイル書き出し/共有は
 * exportRestaurants.ts が担う。
 */

export const EXPORT_HEADERS = [
  "name",
  "source_url",
  "extra_urls",
  "genres",
  "areas",
  "tags",
  "lists",
  "address",
  "nearest_station",
  "price_range",
  "memo",
  "desire_level",
  "favorite",
  "personal_rating",
  "hall_of_fame",
  "visited",
  "visit_count",
  "archived",
  "created_at",
  "last_visited_at",
  "phone",
  "business_status",
  "pinned_at",
  "pins", // 通常ピンの解除条件と色付きピン(JSON)
  "nickname",
  "emoji",
  "url_labels", // URLごとの名前と用途(JSON)
];

/**
 * 下書きがあるときだけ足す列(docs/specs/drafts.md D4)。
 * メモ・URL・日時は既存の列で人が読める形にし、復元に要る正確な値は draft_data(JSON)に持つ。
 */
export const DRAFT_HEADERS = ["row_type", "draft_data"];

/** CSVに入れられる下書きか。CSVは画像を運べないので、画像だけの下書きは対象外。 */
function isCsvDraft(draft: Draft): boolean {
  return hasDraftContent({ ...draft, imageUri: undefined, form: withoutPhotos(draft.form) });
}

/** 画像だけなのでCSVには入らない下書きの件数。書き出す前に知らせる。 */
export function countImageOnlyDrafts(drafts: Draft[]): number {
  return drafts.filter((draft) => !isCsvDraft(draft)).length;
}

/** 店舗一覧を CSV 文字列へ。複数値(URL/ジャンル/エリア/タグ/リスト)は "|" 区切り。 */
export function buildRestaurantsCsv(list: Restaurant[], drafts: Draft[] = []): string {
  const draftRows = drafts.filter(isCsvDraft).map(toDraftRow);
  const rows = list.map((r) => [
    r.name,
    r.sourceUrl ?? "",
    (r.extraUrls ?? []).join("|"),
    r.genres.map((g) => g.name).join("|"),
    r.areas.map((a) => a.name).join("|"),
    r.tags.map((t) => t.name).join("|"),
    r.lists.map((l) => l.name).join("|"),
    r.address ?? "",
    r.nearestStation ?? "",
    r.priceRange ?? "",
    r.memo ?? "",
    r.desireLevel,
    r.favorite ? "1" : "0",
    r.personalRating,
    r.hallOfFame ? "1" : "0",
    r.visited ? "1" : "0",
    r.visitCount,
    r.archived ? "1" : "0",
    r.createdAt,
    r.lastVisitedAt ?? "",
    r.phone ?? "",
    r.businessStatus ?? "",
    r.pinnedAt ?? "",
    toPinCell(r),
    r.nickname ?? "",
    r.emoji ?? "",
    r.urlLabels ? JSON.stringify(r.urlLabels) : "",
  ]);
  if (draftRows.length === 0) return toCsv(EXPORT_HEADERS, rows.map(toSafeRow));
  return toCsv(
    [...EXPORT_HEADERS, ...DRAFT_HEADERS],
    [...rows.map((row) => [...row, "restaurant", ""]), ...draftRows].map(toSafeRow),
  );
}

function toPinCell({ pinRelease, pins }: Restaurant): string {
  const colors = toPinRecords(pins);
  return pinRelease || colors.length > 0 ? JSON.stringify({ normal: pinRelease, colors }) : "";
}

function toSafeRow<T>(row: T[]): (T | string)[] {
  return row.map((cell) => (typeof cell === "string" ? escapeFormula(cell) : cell));
}

function toDraftRow(draft: Draft): string[] {
  const columns: Record<string, string> = {
    source_url: draft.urls[0] ?? "",
    extra_urls: draft.urls.slice(1).join("|"),
    lists: draft.listName ?? "",
    memo: draft.memo ?? "",
    created_at: draft.createdAt,
    row_type: "draft",
    draft_data: JSON.stringify({
      id: draft.id,
      urls: draft.urls,
      sourceType: draft.sourceType,
      listName: draft.listName,
      form: withoutPhotos(draft.form),
      updatedAt: draft.updatedAt,
    }),
  };
  // 店名の列は空のまま。古いアプリは店名の無い行を読み飛ばすため、空の店が作られない。
  return [...EXPORT_HEADERS, ...DRAFT_HEADERS].map((header) => columns[header] ?? "");
}
