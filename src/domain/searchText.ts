import type { Restaurant } from "./models";

/**
 * 検索用の表記揺れ吸収 (docs/specs/save-and-browse.md B1・B2)。
 * NFKC → 小文字化 → カタカナをひらがなへ → 空白除去。表示する原文は変えない。
 * 同じ店かどうかの判定(取り込みの重複スキップ)には使わない。そちらは strictNameKey を使う。
 */

/** 検索キーの作り方を変えたら上げる。起動時に保存済みの行を作り直す(bootstrap.ts)。 */
export const SEARCH_KEY_VERSION = 1;

export function normalizeSearchText(value: string | undefined | null): string {
  return (value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .replace(/\s+/g, "");
}

/** 取り込み・復元の重複判定に使う店名キー。かな・空白の違いは別の店として残す。 */
export function strictNameKey(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

/** 店名以外で横断検索の対象になる本文(住所・店舗メモ)。ラベルは関連テーブルから引く。 */
export function buildSearchText(input: { address?: string | null; memo?: string | null }): string {
  return [input.address, input.memo].map(normalizeSearchText).filter(Boolean).join("\n");
}

/** 店名以外で一致した理由。店名で一致していれば undefined。 */
export function describeSearchMatch(
  restaurant: Pick<Restaurant, "name" | "address" | "memo" | "tags" | "genres" | "areas">,
  query: string | undefined,
): string | undefined {
  const key = normalizeSearchText(query);
  if (!key || normalizeSearchText(restaurant.name).includes(key)) return undefined;
  const hit = (value: string | undefined) => normalizeSearchText(value).includes(key);
  const label = (labels: { name: string }[]) => labels.find((item) => hit(item.name))?.name;
  const area = label(restaurant.areas);
  if (area) return `エリア「${area}」に一致`;
  const genre = label(restaurant.genres);
  if (genre) return `ジャンル「${genre}」に一致`;
  const tag = label(restaurant.tags);
  if (tag) return `タグ「${tag}」に一致`;
  if (hit(restaurant.memo)) return `メモに一致: ${excerpt(restaurant.memo!, key)}`;
  if (hit(restaurant.address)) return `住所に一致: ${restaurant.address!}`;
  return undefined;
}

/** 一致した行だけを短く抜き出す。 */
function excerpt(text: string, key: string): string {
  const line = text.split("\n").find((part) => normalizeSearchText(part).includes(key)) ?? text;
  const trimmed = line.replace(/\s+/g, " ").trim();
  return trimmed.length > 40 ? `${trimmed.slice(0, 40)}…` : trimmed;
}
