import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { Alert } from "react-native";

import type { Restaurant } from "@/domain/models";
import { buildExternalMapUrl } from "@/services/externalMap";
import { showToast } from "@/ui/Toast";

/** 値をコピーして短く知らせる (docs/specs/save-and-browse.md C2)。 */
export async function copyText(label: string, value: string): Promise<void> {
  try {
    await Clipboard.setStringAsync(value);
    showToast(`${label}をコピーしました`);
  } catch {
    showToast("コピーできませんでした");
  }
}

/** 外部アプリで開く。開けない端末ではコピーできるようにし、行き止まりにしない。 */
export function openLink(url: string, label = "リンク", copyValue = url): void {
  Linking.openURL(url).catch(() =>
    Alert.alert(`${label}を開けませんでした`, copyValue, [
      { text: "閉じる", style: "cancel" },
      { text: "コピー", onPress: () => void copyText(label, copyValue) },
    ]),
  );
}

export function openRestaurantMap(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls">,
): void {
  openLink(buildExternalMapUrl(restaurant), "地図");
}
