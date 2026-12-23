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
    return null;
  }
  const result = camera
    ? await ImagePicker.launchCameraAsync(PICKER_OPTIONS)
    : await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const uri = await persistWithRetry(asset.uri);
  return uri ? { uri, takenOn: photoTakenDate(asset.exif) } : null;
}

/** 端末へのコピーに失敗したら、再試行するか画像なしで続けるかを本人が選ぶ。 */
export async function persistWithRetry(sourceUri: string): Promise<string | null> {
  for (;;) {
    try {
      return await persistImage(sourceUri);
    } catch {
      const retry = await new Promise<boolean>((resolve) =>
        Alert.alert(
          "画像を保存できませんでした",
          "端末の空き容量を確認してください。画像なしでも続けられます。",
          [
            { text: "画像なしで続ける", style: "cancel", onPress: () => resolve(false) },
            { text: "再試行", onPress: () => resolve(true) },
          ],
          { onDismiss: () => resolve(false) },
        ),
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
