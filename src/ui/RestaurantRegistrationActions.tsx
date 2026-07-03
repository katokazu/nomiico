import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { Button } from "@/ui/Button";

interface RestaurantRegistrationActionsProps {
  title?: string;
}

/** カメラ/保存済み画像/通常入力から始める共通の店舗登録入口。 */
export function RestaurantRegistrationActions({ title }: RestaurantRegistrationActionsProps) {
  const [picking, setPicking] = useState(false);

  const openFormWithImage = (thumbnailUrl: string) => {
    router.push({
      pathname: "/restaurant-form",
      params: { thumbnailUrl, sourceType: "screenshot" },
    });
  };

  const startFromCamera = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("カメラを使えません", "端末の設定からカメラの利用を許可してください。");
      return;
    }

    setPicking(true);
    try {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        openFormWithImage(result.assets[0].uri);
      }
    } finally {
      setPicking(false);
    }
  };

  const startFromLibrary = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("画像を選択できません", "端末の設定から写真へのアクセスを許可してください。");
      return;
    }

    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        allowsMultipleSelection: false,
      });
      if (!result.canceled && result.assets[0]) {
        openFormWithImage(result.assets[0].uri);
      }
    } finally {
      setPicking(false);
    }
  };

  return (
    <View style={styles.container}>
      {!!title && <Text style={styles.title}>{title}</Text>}
      <Button label="カメラで撮影して登録" onPress={startFromCamera} disabled={picking} />
      <Button
        label="保存済み画像から登録"
        variant="secondary"
        onPress={startFromLibrary}
        disabled={picking}
      />
      <Button
        label="シンプルに新規追加"
        variant="secondary"
        onPress={() => router.push("/restaurant-form")}
        disabled={picking}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  title: { fontSize: 16, fontWeight: "800", color: "#111827" },
});
