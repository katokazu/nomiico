import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { colors, radii } from "@/ui/theme";

interface ToggleBadgeProps {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  active: boolean;
  activeColor: string;
  /** アクティブ時の文字・アイコン色。ゴールドなど明るい地色では濃色を渡す。既定は白。 */
  activeFgColor?: string;
  /** アクティブ時の枠線色。未指定はactiveColorと同じ。 */
  activeBorderColor?: string;
  onPress: () => void;
  disabled?: boolean;
}

/**
 * 殿堂入り/訪問済みなどのON/OFFタイルボタン。アイコンを上に置いた正方形に近い形。
 * 押下時は「ポンッ」と一瞬膨らんで戻るポップアニメーションで押した感を出す。
 */
export function ToggleBadge({
  icon,
  label,
  active,
  activeColor,
  activeFgColor = "#FFFFFF",
  activeBorderColor,
  onPress,
  disabled = false,
}: ToggleBadgeProps) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePress = () => {
    scale.set(
      withSequence(withTiming(1.12, { duration: 90 }), withSpring(1, { damping: 12, stiffness: 260 })),
    );
    onPress();
  };

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        style={[
          styles.tile,
          active && {
            backgroundColor: activeColor,
            borderColor: activeBorderColor ?? activeColor,
          },
          disabled && styles.disabled,
        ]}
      >
        <Ionicons name={icon} size={28} color={active ? activeFgColor : colors.faint} />
        <Text style={[styles.label, active && { color: activeFgColor }]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 96,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  label: { fontSize: 13, fontWeight: "600", color: colors.sub },
  disabled: { opacity: 0.5 },
});
