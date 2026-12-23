import * as Clipboard from "expo-clipboard";
import * as Linking from "expo-linking";
import { Alert } from "react-native";

import type { Restaurant } from "@/domain/models";
import { isHttpUrl } from "@/domain/urlNormalize";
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

/**
 * Webのリンクを外部アプリで開く。開いてよいのは http/https だけ (docs/standards/security.md)。
 * 取り込んだバックアップには別アプリを操作するURLが紛れうるので、保存時の検査に頼らずここで止める。
 */
export function openLink(url: string, label = "リンク"): void {
  if (isHttpUrl(url)) openExternal(url, label, url);
  else offerCopy(label, url);
}

/** 電話画面を開く。dial は dialableNumber で確かめた番号、phone は登録された表記。 */
export function openDialer(dial: string, phone: string): void {
  openExternal(`tel:${dial}`, "電話", phone);
}

/** 開けない端末ではコピーできるようにし、行き止まりにしない。 */
function openExternal(url: string, label: string, copyValue: string): void {
  Linking.openURL(url).catch(() => offerCopy(label, copyValue));
}

function offerCopy(label: string, value: string): void {
  Alert.alert(`${label}を開けませんでした`, value, [
    { text: "閉じる", style: "cancel" },
    { text: "コピー", onPress: () => void copyText(label, value) },
  ]);
}

export function openRestaurantMap(
  restaurant: Pick<Restaurant, "name" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls">,
): void {
  openLink(buildExternalMapUrl(restaurant), "地図");
}
