import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";

/**
 * カメラ/フォトライブラリからの画像取得の共通処理。
 * 権限拒否時はユーザーへ案内してnullを返す(呼出側は何もしない)。
 */

export async function pickImageFromCamera(): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert("カメラを使えません", "端末の設定からカメラの利用を許可してください。");
    return null;
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    quality: 0.8,
  });
  if (result.canceled || !result.assets[0]) {
    return null;
  }
  return result.assets[0].uri;
}

export async function pickImageFromLibrary(): Promise<string | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert("画像を選択できません", "端末の設定から写真へのアクセスを許可してください。");
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
    allowsMultipleSelection: false,
  });
  if (result.canceled || !result.assets[0]) {
    return null;
  }
  return result.assets[0].uri;
}
