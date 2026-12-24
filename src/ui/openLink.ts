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
export function openLink(url: string): void {
  if (isHttpUrl(url)) openExternal(url, "リンク", { label: "URL", value: url });
  else offerCopy("リンク", { label: "URL", value: url });
}

/** 電話画面を開く。dial は dialableNumber で確かめた番号、phone は登録された表記。 */
export function openDialer(dial: string, phone: string): void {
  openExternal(`tel:${dial}`, "電話", { label: "電話番号", value: phone });
}

interface CopyTarget {
  label: string;
  value: string;
}

/**
 * 開けない端末ではコピーできるようにし、行き止まりにしない (docs/specs/follow-up/quality.md PERF10)。
 * 通信できるかは事前に調べない。オフラインの地図など、つながらなくても使えるアプリを止めないため。
 */
function openExternal(url: string, name: string, copy: CopyTarget): void {
  Linking.openURL(url).catch(() => offerCopy(name, copy, () => openExternal(url, name, copy)));
}

function offerCopy(name: string, { label, value }: CopyTarget, retry?: () => void): void {
  Alert.alert(
    `${name}を開けませんでした`,
    `${retry ? "開くアプリがないか、いま使えない状態です。保存した内容はそのまま残っています。\n\n" : ""}${value}`,
    [
      { text: "閉じる", style: "cancel" },
      ...(retry ? [{ text: "もう一度試す", onPress: retry }] : []),
      { text: `${label}をコピー`, onPress: () => void copyText(label, value) },
    ],
  );
}

/** 開けないときは、ほかの地図アプリで探せるように住所(無ければ店名)をコピーできる。 */
export function openRestaurantMap(
  restaurant: Pick<
    Restaurant,
    "name" | "address" | "areas" | "nearestStation" | "sourceUrl" | "extraUrls"
  >,
): void {
  openExternal(
    buildExternalMapUrl(restaurant),
    "地図",
    restaurant.address
      ? { label: "住所", value: restaurant.address }
      : { label: "店名", value: restaurant.name },
  );
}
