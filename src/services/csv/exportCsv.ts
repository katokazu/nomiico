import type { Restaurant } from "@/domain/models";

import { toCsv } from "./csv";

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
];

/** 店舗一覧を CSV 文字列へ。複数値(URL/ジャンル/エリア/タグ/リスト)は "|" 区切り。 */
export function buildRestaurantsCsv(list: Restaurant[]): string {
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
  ]);
  return toCsv(EXPORT_HEADERS, rows);
}
