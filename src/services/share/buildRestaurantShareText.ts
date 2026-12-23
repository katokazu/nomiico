import type { Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { buildExternalMapUrl, buildMapSearchUrl } from "@/services/externalMap";

/**
 * 店舗・候補の共有文 (docs/specs/restaurant-sharing.md)。I/Oを持たない純関数。
 * 店名・エリア・予算・地図リンク以外は渡さない。評価・メモ・訪問・リスト・ピン留めなどの
 * 個人的な情報が混ざらないよう、店舗の値は toShareItem でここに必要な分だけ取り出す。
 */

export type ShareContext = "candidates" | "decided" | "restaurant";

export interface ShareItem {
  id: string; // 画面側で存在を再確認するためだけに使い、本文には出さない
  name: string;
  area?: string;
  budget?: string;
  mapUrl: string;
}

export const SHARE_SIGNATURE = "nomiicoで選びました";

export function toShareItem(
  restaurant: Pick<
    Restaurant,
    "id" | "name" | "areas" | "nearestStation" | "priceRange" | "sourceUrl" | "extraUrls"
  >,
): ShareItem {
  return {
    id: restaurant.id,
    name: restaurant.name,
    area: restaurant.areas[0]?.name ?? restaurant.nearestStation,
    budget: priceRangeLabel(restaurant.priceRange),
    mapUrl: buildShareMapUrl(restaurant),
  };
}

export function defaultShareIntro(context: ShareContext, count: number): string {
  if (context === "decided") return "ここに決まったよ";
  return count > 1 ? "今度このへんどう？" : "ここどう？";
}

/** 冒頭文は空でもよい。複数の店だけに①からの連番と「どこがいい？」を付ける。 */
export function buildRestaurantShareText(
  items: ShareItem[],
  options: { intro: string; signature: boolean },
): string {
  const multiple = items.length > 1;
  const blocks = items.map((item, index) => {
    const meta = [item.area, item.budget].filter(Boolean).join(" / ");
    return [`${multiple ? `${circledNumber(index)} ` : ""}${item.name}`, meta, item.mapUrl]
      .filter(Boolean)
      .join("\n");
  });
  const closing = [multiple ? "どこがいい？" : "", options.signature ? SHARE_SIGNATURE : ""]
    .filter(Boolean)
    .join("\n");
  return [options.intro.trim(), ...blocks, closing].filter(Boolean).join("\n\n");
}

function circledNumber(index: number): string {
  return index < 20 ? String.fromCharCode(0x2460 + index) : `${index + 1}.`;
}

/**
 * 共有してよい地図リンク。登録済みの Google マップ URL でも、認証情報・現在地・経由地を含むもの、
 * 地図以外のものは渡さず、店名と公開するエリアから検索 URL を作り直す。
 */
function buildShareMapUrl(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls">,
): string {
  const registered = [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])].find(
    (url): url is string => !!url && isShareableMapUrl(url),
  );
  if (registered) return buildExternalMapUrl({ ...restaurant, sourceUrl: registered, extraUrls: [] });
  return buildMapSearchUrl(restaurant);
}

/** 検索で許すクエリ。ほかのパラメータは追跡用・個人用の値を含みうるため、付いていれば使わない。 */
const ALLOWED_MAP_PARAMS = new Set(["api", "query", "query_place_id", "q", "cid", "hl", "gl"]);

export function isShareableMapUrl(input: string): boolean {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const path = decodeURIComponentSafe(url.pathname).toLowerCase();

  // 短縮リンクは中身を確かめられない(経路や現在地を含みうる)が、店舗ページの「共有」で
  // 渡される標準の形なので、余分なクエリが無いときだけ許す。
  if (host === "maps.app.goo.gl") {
    return /^\/[a-z0-9]+$/i.test(url.pathname) && [...url.searchParams.keys()].length === 0;
  }

  const isGoogle = /^(www\.|maps\.)?google\.(com|co\.jp|[a-z]{2,3})$/.test(host);
  if (!isGoogle) return false;
  const isMapPath = host.startsWith("maps.") || path === "/maps" || path.startsWith("/maps/");
  if (!isMapPath) return false;
  // 経路(出発地・経由地)、マイマップ、タイムライン、共有位置情報は渡さない。
  if (/\/(dir|d|timeline|contrib|placelists|@me)(\/|$)/.test(path)) return false;
  if ([...url.searchParams.keys()].some((key) => !ALLOWED_MAP_PARAMS.has(key.toLowerCase()))) {
    return false;
  }
  // 店舗か検索語を指すものだけ。座標だけの URL は自宅や現在地の可能性があるため渡さない。
  const terms = [
    /\/(?:place|search)\/([^/]*)/.exec(path)?.[1],
    url.searchParams.get("query"),
    url.searchParams.get("q"),
  ].filter((term): term is string => !!term?.trim());
  if (terms.some(isCoordinates)) return false;
  return terms.length > 0 || /^\d+$/.test(url.searchParams.get("cid") ?? "");
}

/** 「35.68,139.76」「loc:35.68 139.76」「35°41'22"N 139°…」のような、場所の名前ではない値。 */
function isCoordinates(term: string): boolean {
  const value = term.normalize("NFKC").replace(/\+/g, " ").trim();
  return (
    /[°º]/.test(value) ||
    /^(loc:|geo:)?\s*[(]?\s*[-+]?\d{1,3}(\.\d+)?\s*[, ]\s*[-+]?\d{1,3}(\.\d+)?/i.test(value) ||
    /^[2-9cfghjmpqrvwx]{4,8}\+?[2-9cfghjmpqrvwx]{0,3}$/i.test(term.trim()) && term.includes("+")
  );
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
