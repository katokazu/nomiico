import { useQuery } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { Button } from "@/ui/Button";
import { StarRating } from "@/ui/StarRating";

/**
 * 保存タブ (docs/specs/home-and-decision-ux.md #保存タブ)。
 *
 * TODO(実装): 一覧をそのまま「決める」入力に変える。並べ替え(行きたい度/古い順/未訪問)・
 * 絞り込み(エリア/ジャンル)をスワイプ・ガチャへそのまま渡す。左スワイプでarchived=1。
 */
export default function SavedScreen() {
  const [picking, setPicking] = useState(false);
  const { data: restaurants, isLoading } = useQuery({
    queryKey: ["restaurants", {}],
    queryFn: () => localSqliteRepository.restaurants.list({}),
  });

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
      <View style={styles.registration}>
        <Text style={styles.registrationTitle}>お店を登録</Text>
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
      {!isLoading && (restaurants?.length ?? 0) === 0 && (
        <Text style={styles.empty}>保存したお店はまだありません。</Text>
      )}
      <FlatList
        data={restaurants ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <RestaurantRow restaurant={item} />}
      />
    </View>
  );
}

function RestaurantRow({ restaurant }: { restaurant: Restaurant }) {
  const meta = [restaurant.genre, restaurant.area].filter(Boolean).join(" / ");

  return (
    <Pressable
      style={styles.row}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } })}
    >
      <View style={styles.rowMain}>
        <Text style={styles.rowTitle}>{restaurant.name}</Text>
        {meta.length > 0 && <Text style={styles.rowMeta}>{meta}</Text>}
        <Text style={styles.rowDays}>{daysAgoLabel(restaurant.createdAt)}</Text>
      </View>
      <StarRating value={restaurant.desireLevel} size={14} />
    </Pressable>
  );
}

function daysAgoLabel(createdAt: string): string {
  const days = Math.max(
    0,
    Math.floor((Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24)),
  );
  return days === 0 ? "今日保存" : `保存から${days}日`;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 16 },
  registration: { gap: 10 },
  registrationTitle: { fontSize: 16, fontWeight: "800", color: "#111827" },
  empty: { fontSize: 14, color: "#6B7280", textAlign: "center", marginTop: 40 },
  list: { gap: 10 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    padding: 14,
  },
  rowMain: { gap: 4, flex: 1, marginRight: 12 },
  rowTitle: { fontSize: 16, fontWeight: "600" },
  rowMeta: { fontSize: 13, color: "#6B7280" },
  rowDays: { fontSize: 12, color: "#9CA3AF" },
});
