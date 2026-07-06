import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/ui/Button";
import { pickImageFromCamera, pickImageFromLibrary } from "@/ui/imagePicker";
import { themedStyles } from "@/ui/theme";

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

  const startFromPicker = async (picker: () => Promise<string | null>) => {
    setPicking(true);
    try {
      const uri = await picker();
      if (uri) {
        openFormWithImage(uri);
      }
    } finally {
      setPicking(false);
    }
  };

  return (
    <View style={styles.container}>
      {!!title && <Text style={styles.title}>{title}</Text>}
      <Button
        label="カメラで撮影して登録"
        icon="camera-outline"
        variant="secondary"
        onPress={() => startFromPicker(pickImageFromCamera)}
        disabled={picking}
      />
      <Button
        label="保存済み画像から登録"
        icon="images-outline"
        variant="secondary"
        onPress={() => startFromPicker(pickImageFromLibrary)}
        disabled={picking}
      />
      <Button
        label="Webで探して登録"
        icon="search-outline"
        variant="secondary"
        onPress={() =>
          router.push({
            pathname: "/restaurant-form",
            params: { startWebSearch: "1" },
          })
        }
        disabled={picking}
      />
      <Button
        label="シンプルに新規追加"
        icon="create-outline"
        variant="secondary"
        onPress={() => router.push("/restaurant-form")}
        disabled={picking}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 10 },
    title: { fontSize: 16, fontWeight: "800", color: c.ink },
  }),
);
