import type { Restaurant } from "@/domain/models";
import { detectSourceType } from "@/domain/urlNormalize";

/**
 * 決定後の「行く」用の外部マップURLを組み立てる (docs/specs/decide-flow.md #完了後go)。
 * source_urlがGoogleマップURLならそのまま開き、それ以外は店名+エリアのマップ検索URLに落とす。
 * 開いてよいのはhttp/httpsのみ (docs/standards/security.md)。
 */
export function buildExternalMapUrl(
  restaurant: Pick<Restaurant, "name" | "area" | "nearestStation" | "sourceUrl">,
): string {
  const sourceMapUrl = googleMapsUrlFromSource(restaurant.sourceUrl);
  if (sourceMapUrl) {
    return sourceMapUrl;
  }
  const query = [restaurant.name, restaurant.area ?? restaurant.nearestStation]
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
