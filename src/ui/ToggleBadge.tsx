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

/** 殿堂入り/訪問済みなどのON/OFFバッジボタン。 */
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
        styles.badge,
        active && { backgroundColor: activeColor, borderColor: activeColor },
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={16} color={active ? "#FFFFFF" : "#9CA3AF"} />
      <Text style={[styles.label, active && styles.labelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
  },
  label: { fontSize: 14, fontWeight: "600", color: "#6B7280" },
  labelOn: { color: "#FFFFFF" },
  disabled: { opacity: 0.5 },
});
