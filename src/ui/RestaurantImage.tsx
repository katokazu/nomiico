import { Ionicons } from "@expo/vector-icons";
import { Image, StyleSheet, Text, View, type StyleProp, type ImageStyle } from "react-native";

import { colors } from "@/ui/theme";

interface RestaurantImageProps {
  uri?: string;
  style: StyleProp<ImageStyle>;
  iconSize?: number;
  showLabel?: boolean;
}

/** 店舗画像。未保存の場合は同じ枠でNo Imageを表示する。 */
export function RestaurantImage({
  uri,
  style,
  iconSize = 24,
  showLabel = true,
}: RestaurantImageProps) {
  if (uri) {
    return <Image source={{ uri }} style={style} />;
  }
  return (
    <View style={[style, styles.placeholder]}>
      <Ionicons name="image-outline" size={iconSize} color={colors.faint} />
      {showLabel && <Text style={styles.label}>No Image</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#EFE7DC",
  },
  label: { fontSize: 11, fontWeight: "700", color: colors.faint },
});
