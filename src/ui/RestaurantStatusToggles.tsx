import { StyleSheet, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { ToggleBadge } from "@/ui/ToggleBadge";
import { colors } from "@/ui/theme";

export type RestaurantStatusKey = "hallOfFame" | "favorite" | "visited";

/**
 * 殿堂入り/お気に入り/訪問済みのトグルタイル。登録フォームと店舗詳細で共用する。
 * 3つは独立したフラグ(docs/domain-models/restaurant.md)。
 */
export function RestaurantStatusToggles({
  value,
  onToggle,
  disabled = false,
}: {
  value: Pick<Restaurant, RestaurantStatusKey>;
  onToggle: (key: RestaurantStatusKey) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.row}>
      <ToggleBadge
        icon="trophy"
        label="殿堂入り"
        active={value.hallOfFame}
        activeColor="#FFC93C"
        activeFgColor="#7A5200"
        activeBorderColor="#E8B004"
        activeGradient={colors.goldGradient}
        onPress={() => onToggle("hallOfFame")}
        disabled={disabled}
      />
      <ToggleBadge
        icon="heart"
        label="お気に入り"
        active={value.favorite}
        activeColor={colors.heart}
        onPress={() => onToggle("favorite")}
        disabled={disabled}
      />
      <ToggleBadge
        icon="checkmark-circle"
        label="訪問済み"
        active={value.visited}
        activeColor={colors.success}
        onPress={() => onToggle("visited")}
        disabled={disabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center" },
});
