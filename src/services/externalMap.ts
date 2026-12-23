import type { Restaurant } from "@/domain/models";
import { detectSourceType } from "@/domain/urlNormalize";

/**
 * 決定後の「行く」用の外部マップURLを組み立てる (docs/specs/decide-flow.md #完了後go)。
 * 登録URL(source_url + extra_urls)にGoogleマップURLがあればそのまま開き、
 * なければ店名+エリアのマップ検索URLに落とす。
 * 開いてよいのはhttp/httpsのみ (docs/standards/security.md)。
 */
export function buildExternalMapUrl(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls">,
): string {
  const registeredUrls = [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])];
  for (const url of registeredUrls) {
    const sourceMapUrl = googleMapsUrlFromSource(url);
    if (sourceMapUrl) {
      return sourceMapUrl;
    }
  }
  return buildMapSearchUrl(restaurant);
}

/** 店名とエリア(無ければ最寄駅)で引くGoogleマップの検索URL。 */
export function buildMapSearchUrl(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation">,
): string {
  const query = [restaurant.name, restaurant.areas[0]?.name ?? restaurant.nearestStation]
    .filter(Boolean)
    .join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function googleMapsUrlFromSource(sourceUrl: string | undefined): string | undefined {
  if (!sourceUrl) {
    return undefined;
  }
  try {
    const url = new URL(sourceUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return detectSourceType(sourceUrl) === "googlemap" ? sourceUrl : undefined;
}
