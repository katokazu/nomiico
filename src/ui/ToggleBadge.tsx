import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text } from "react-native";

interface ToggleBadgeProps {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  active: boolean;
  activeColor: string;
  onPress: () => void;
  disabled?: boolean;
}

/** 殿堂入り/訪問済みなどのON/OFFタイルボタン。アイコンを上に置いた正方形に近い形。 */
export function ToggleBadge({
  icon,
  label,
  active,
  activeColor,
  onPress,
  disabled = false,
}: ToggleBadgeProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.tile,
        active && { backgroundColor: activeColor, borderColor: activeColor },
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={28} color={active ? "#FFFFFF" : "#9CA3AF"} />
      <Text style={[styles.label, active && styles.labelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 96,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
  },
  label: { fontSize: 13, fontWeight: "600", color: "#6B7280" },
  labelOn: { color: "#FFFFFF" },
  disabled: { opacity: 0.5 },
});
