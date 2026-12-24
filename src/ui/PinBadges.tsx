import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { themedStyles } from "@/ui/theme";

/** 店に付いている色付きピン。色・形・名前の3つで示す (PIN01)。 */
export function PinBadges({ restaurant }: { restaurant: Pick<Restaurant, "pins"> }) {
  if (!restaurant.pins?.length) return null;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`ピン ${restaurant.pins.map((pin) => pin.type.name).join("、")}`}
    >
      {restaurant.pins.map(({ type }) => (
        <View key={type.id} style={[styles.badge, { borderColor: pinColor(type.color) }]}>
          <Ionicons name={pinIcon(type)} size={11} color={pinColor(type.color)} />
          <Text style={styles.label} numberOfLines={1}>
            {type.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
    badge: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      maxWidth: 140,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: c.surface,
    },
    label: { flexShrink: 1, fontSize: 11, fontWeight: "600", color: c.body },
  }),
);
