import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { displayName } from "@/domain/restaurantDisplay";
import { BottomSheet } from "@/ui/BottomSheet";
import { RestaurantShareSheet } from "@/ui/RestaurantShareSheet";
import { colors, themedStyles } from "@/ui/theme";
import { useQuickMenuStore } from "@/ui/useRestaurantRowActions";

/** 一覧の行の長押し・「…」で開くメニュー (QUICK07)。画面をまたいで1つだけ置く。 */
export function QuickMenuSheet() {
  const target = useQuickMenuStore((state) => state.target);
  const close = useQuickMenuStore((state) => state.close);
  const [sharing, setSharing] = useState<Restaurant | null>(null);

  if (sharing) {
    return (
      <RestaurantShareSheet
        context="restaurant"
        restaurants={[sharing]}
        onClose={() => setSharing(null)}
      />
    );
  }
  if (!target) return null;
  const { restaurant, actions } = target;
  const run = (action: () => void) => () => {
    close();
    action();
  };
  return (
    <BottomSheet visible title={displayName(restaurant)} onClose={close}>
      <Item
        icon="pin-outline"
        label="ピンを選ぶ"
        onPress={run(() => actions.onOpenPins(restaurant))}
      />
      <Item
        icon={restaurant.favorite ? "heart" : "heart-outline"}
        label={restaurant.favorite ? "お気に入りから外す" : "お気に入りに入れる"}
        onPress={run(() => actions.onToggleFavorite(restaurant))}
      />
      <Item
        icon="map-outline"
        label="地図を開く"
        onPress={run(() => actions.onOpenMap(restaurant))}
      />
      <Item
        icon="checkmark-done-outline"
        label="行った記録を付ける"
        onPress={run(() =>
          router.push({ pathname: "/visit-form", params: { restaurantId: restaurant.id } }),
        )}
      />
      <Item
        icon="share-social-outline"
        label="このお店を共有"
        onPress={run(() => setSharing(restaurant))}
      />
      <Item
        icon="create-outline"
        label="お店の情報を編集"
        onPress={run(() =>
          router.push({ pathname: "/restaurant-form", params: { id: restaurant.id } }),
        )}
      />
      {/* 誤って押さないよう、ほかの操作から離す。押しても確認してからゴミ箱へ移す。 */}
      <View style={styles.separated}>
        <Item
          icon="trash-outline"
          label="このお店を削除"
          color={colors.danger}
          onPress={run(() => actions.onRequestDelete(restaurant))}
        />
      </View>
    </BottomSheet>
  );
}

function Item({
  icon,
  label,
  color = colors.body,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  color?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 48, borderRadius: 10 },
    pressed: { backgroundColor: c.surfaceAlt },
    label: { fontSize: 16, fontWeight: "600", flexShrink: 1 },
    separated: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border },
  }),
);
