import * as ImagePicker from "expo-image-picker";
import { Alert, Linking } from "react-native";

import { photoTakenDate } from "@/domain/photoDate";
import { persistImage } from "@/services/media/persistImage";

/**
 * カメラ/フォトライブラリからの画像取得の共通処理。
 * 権限拒否・保存失敗はユーザーへ案内してnullを返す(呼出側は入力をそのまま保つ)。
 * 取得した画像は永続領域へコピーして返す(キャッシュ削除で消えないように)。
 */

export interface PickedImage {
  uri: string;
  /** 撮影日(YYYY-MM-DD)。写真に記録が無ければ undefined。 */
  takenOn?: string;
}

/** 縮小と圧縮は persistImage で一度だけ行う。ここで重ねて画質を落とさない。 */
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  quality: 1,
  exif: true,
  allowsMultipleSelection: false,
};

export async function pickImage(source: "camera" | "library"): Promise<PickedImage | null> {
  const [asset] = await chooseAssets(source, false);
  if (!asset) return null;
  const uri = await persistWithRetry(asset.uri);
  return uri ? { uri, takenOn: photoTakenDate(asset.exif) } : null;
}

/**
 * 複数の写真を選ぶ。保存できなかった分は、できた分を活かしたまま、何枚かを示して再試行できる。
 */
export async function pickImages(source: "camera" | "library"): Promise<string[]> {
  const assets = await chooseAssets(source, true);
  const saved = new Map<string, string>();
  for (;;) {
    for (const { uri } of assets) {
      if (saved.has(uri)) continue;
      try {
        saved.set(uri, await persistImage(uri));
      } catch {
        // 残りも試し、失敗した枚数をまとめて知らせる。
      }
    }
    const failed = assets.filter(({ uri }) => !saved.has(uri)).length;
    if (failed === 0) break;
    const message =
      saved.size > 0
        ? `${saved.size}枚は追加できます。残りの${failed}枚は、端末の空き容量を確認してください。`
        : "端末の空き容量を確認してください。";
    if (!(await askRetry(`${failed}枚の写真を保存できませんでした`, message, "失敗した分を除いて続ける"))) {
      break;
    }
  }
  return assets.flatMap(({ uri }) => saved.get(uri) ?? []);
}

async function chooseAssets(
  source: "camera" | "library",
  multiple: boolean,
): Promise<ImagePicker.ImagePickerAsset[]> {
  const camera = source === "camera";
  const permission = camera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(
      camera ? "カメラを使えません" : "画像を選択できません",
      camera
        ? "端末の設定からカメラの利用を許可してください。"
        : "端末の設定から写真へのアクセスを許可してください。",
      [
        { text: "閉じる", style: "cancel" },
        { text: "設定を開く", onPress: () => void Linking.openSettings() },
      ],
    );
    return [];
  }
  const result = camera
    ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS)
    : await ImagePicker.launchImageLibraryAsync({
        ...PICKER_OPTIONS,
        allowsMultipleSelection: multiple,
      });
  return result.canceled ? [] : result.assets;
}

function askRetry(title: string, message: string, giveUp: string): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: giveUp, style: "cancel", onPress: () => resolve(false) },
        { text: "再試行", onPress: () => resolve(true) },
      ],
      { onDismiss: () => resolve(false) },
    ),
  );
}

/** 端末へのコピーに失敗したら、再試行するか画像なしで続けるかを本人が選ぶ。 */
export async function persistWithRetry(sourceUri: string): Promise<string | null> {
  for (;;) {
    try {
      return await persistImage(sourceUri);
    } catch {
      const retry = await askRetry(
        "画像を保存できませんでした",
        "端末の空き容量を確認してください。画像なしでも続けられます。",
        "画像なしで続ける",
      );
      if (!retry) return null;
    }
  }
}

export async function pickImageFromCamera(): Promise<string | null> {
  return (await pickImage("camera"))?.uri ?? null;
}

export async function pickImageFromLibrary(): Promise<string | null> {
  return (await pickImage("library"))?.uri ?? null;
}

/** 撮影や写真選びの間にアプリが終了していたとき、Android が預かっている結果を受け取る (PERF09)。 */
export async function takePendingPhoto(): Promise<string | null> {
  const result = await ImagePicker.getPendingResultAsync();
  const uri = result && "assets" in result ? result.assets?.[0]?.uri : undefined;
  return uri ? persistImage(uri) : null;
}
