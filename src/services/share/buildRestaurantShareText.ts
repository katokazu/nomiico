import type { Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { buildMapSearchUrl } from "@/services/externalMap";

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
 * 共有してよい地図リンク。登録済みの URL は検索語・表示位置・経路に自宅や現在地を含みうるため、
 * そのまま渡さず、店を指す ID だけを取り出して組み直す。ID が無ければ店名と公開するエリアで
 * 検索する URL にする。
 */
function buildShareMapUrl(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls">,
): string {
  for (const url of [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])]) {
    const safe = url && canonicalPlaceUrl(url);
    if (safe) return safe;
  }
  return buildMapSearchUrl(restaurant);
}

export function canonicalPlaceUrl(input: string): string | undefined {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
  const host = url.hostname.toLowerCase();

  // 店舗ページの「共有」で渡される短縮リンク。追加のクエリは使わず、リンク本体だけにする。
  if (host === "maps.app.goo.gl") {
    return /^\/[a-z0-9]+\/?$/i.test(url.pathname)
      ? `https://maps.app.goo.gl${url.pathname.replace(/\/$/, "")}`
      : undefined;
  }

  if (!/^(www\.|maps\.)?google\.(com|co\.jp)$/.test(host)) return undefined;
  if (!host.startsWith("maps.") && !/^\/maps(\/|$)/.test(url.pathname)) return undefined;
  // 経路やマイマップの data にも地点の ID が入るため、店舗ページだけを対象にする。
  if (/^\/maps\/place\//.test(url.pathname)) {
    const featureId = /!1s0x[0-9a-f]{1,16}:0x([0-9a-f]{1,16})(?![0-9a-f])/i.exec(url.pathname)?.[1];
    if (featureId) return cidUrl(BigInt(`0x${featureId}`).toString());
  }
  const cid = url.searchParams.get("cid");
  return cid && /^\d{1,20}$/.test(cid) ? cidUrl(cid) : undefined;
}

function cidUrl(cid: string): string {
  return `https://www.google.com/maps?cid=${cid}`;
}
