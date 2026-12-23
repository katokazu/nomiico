import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Image, StyleSheet, Text, View, type StyleProp, type ImageStyle } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

interface RestaurantImageProps {
  uri?: string;
  style: StyleProp<ImageStyle>;
  iconSize?: number;
  showLabel?: boolean;
  onError?: () => void;
}

/**
 * 店舗・訪問・下書きの画像。未保存なら同じ枠で No Image を、保存したのに読めない
 * (ファイルが失われた)ときは、それと分かる表示を出す (docs/specs/choice-and-visit.md U5)。
 */
export function RestaurantImage({
  uri,
  style,
  iconSize = 24,
  showLabel = true,
  onError,
}: RestaurantImageProps) {
  const [brokenUri, setBrokenUri] = useState<string>();
  const broken = !!uri && brokenUri === uri;
  if (uri && !broken) {
    return (
      <Image
        source={{ uri }}
        style={style}
        onError={() => {
          setBrokenUri(uri);
          onError?.();
        }}
      />
    );
  }
  return (
    <View style={[style, styles.placeholder]}>
      <Ionicons
        name={broken ? "alert-circle-outline" : "image-outline"}
        size={iconSize}
        color={colors.faint}
      />
      {showLabel && (
        <Text style={styles.label}>{broken ? "画像を表示できません" : "No Image"}</Text>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    placeholder: {
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      backgroundColor: c.surfaceAlt,
    },
    label: { fontSize: 11, fontWeight: "700", color: c.faint },
  }),
);
