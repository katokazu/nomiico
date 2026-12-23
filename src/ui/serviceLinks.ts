import type { Ionicons } from "@expo/vector-icons";

import { detectSourceType, hostOf, isHttpUrl } from "@/domain/urlNormalize";

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/**
 * URL の見分け (docs/specs/save-and-browse.md A8)。
 * ホスト名だけで判断し、サイトは読まない。知らないサイトは汎用のリンクとして扱う。
 */
export function describeLink(url: string): { icon: IconName; service?: string; host: string } {
  // Web以外のURLは開かないので、サービス名を付けて安全そうに見せない。
  if (!isHttpUrl(url)) return { icon: "link-outline", host: url.slice(0, 40) };
  const host = hostOf(url) ?? url.slice(0, 40);
  switch (detectSourceType(url)) {
    case "instagram":
      return { icon: "logo-instagram", service: "Instagram", host };
    case "googlemap":
      return { icon: "map-outline", service: "Googleマップ", host };
    case "tabelog":
      return { icon: "restaurant-outline", service: "食べログ", host };
    case "line":
      return { icon: "chatbubble-ellipses-outline", service: "LINE", host };
    default:
      return { icon: "link-outline", host };
  }
}
