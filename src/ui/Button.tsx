import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text } from "react-native";

import { colors, radii, themedStyles } from "@/ui/theme";

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  disabled?: boolean;
}

/** 最小の再利用ボタン。実際に使うパターンだけ増やす (docs/patterns/implementation-patterns.md #まだ作らない)。 */
export function Button({ label, onPress, variant = "primary", icon, disabled = false }: ButtonProps) {
  const isPrimary = variant === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.base,
        isPrimary ? styles.primary : styles.secondary,
        pressed && (isPrimary ? styles.primaryPressed : styles.secondaryPressed),
        disabled && styles.disabled,
      ]}
    >
      {icon && (
        <Ionicons name={icon} size={18} color={isPrimary ? colors.onPrimary : colors.primary} />
      )}
      <Text style={[styles.label, !isPrimary && styles.secondaryLabel]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    base: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: 48,
      paddingVertical: 12,
      paddingHorizontal: 20,
      borderRadius: radii.md,
    },
    primary: {
      backgroundColor: c.primary,
      shadowColor: c.primaryDark,
      shadowOpacity: 0.28,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 3,
    },
    primaryPressed: {
      backgroundColor: c.primaryDark,
      shadowOpacity: 0.1,
      elevation: 1,
    },
    secondary: {
      backgroundColor: c.surface,
      borderWidth: 1.5,
      borderColor: c.primaryBorder,
    },
    secondaryPressed: {
      backgroundColor: c.primarySoft,
    },
    disabled: {
      opacity: 0.5,
    },
    label: {
      flexShrink: 1,
      textAlign: "center",
      color: c.onPrimary,
      fontSize: 16,
      fontWeight: "700",
    },
    secondaryLabel: {
      color: c.primary,
    },
  }),
);
