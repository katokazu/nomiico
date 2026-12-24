import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { colors, radii, themedStyles } from "@/ui/theme";

interface ToggleBadgeProps {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  active: boolean;
  activeColor: string;
  /** アクティブ時の文字・アイコン色。ゴールドなど明るい地色では濃色を渡す。既定は白。 */
  activeFgColor?: string;
  /** アクティブ時の枠線色。未指定はactiveColorと同じ。 */
  activeBorderColor?: string;
  /** アクティブ時の背景グラデーション(上→下)。指定時はactiveColorの単色より優先。 */
  activeGradient?: readonly [string, string, ...string[]];
  onPress: () => void;
  disabled?: boolean;
}

/**
 * 殿堂入り/訪問済みなどのON/OFFタイルボタン。アイコンを上に置いた正方形に近い形。
 * 押下時は一度だけ膨らんで戻る短いポップで押した感を出す(バウンドはさせない)。
 */
export function ToggleBadge({
  icon,
  label,
  active,
  activeColor,
  activeFgColor = "#FFFFFF",
  activeBorderColor,
  activeGradient,
  onPress,
  disabled = false,
}: ToggleBadgeProps) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const handlePress = () => {
    scale.set(
      withSequence(
        withTiming(1.12, { duration: 70, easing: Easing.out(Easing.quad) }),
        withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) }),
      ),
    );
    onPress();
  };

  const showGradient = active && !!activeGradient;

  return (
    <Animated.View style={animatedStyle}>
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        accessibilityRole="switch"
        accessibilityState={{ checked: active, disabled }}
        style={[
          styles.tile,
          active && {
            backgroundColor: activeColor,
            borderColor: activeBorderColor ?? activeColor,
          },
          disabled && styles.disabled,
        ]}
      >
        {showGradient && (
          <>
            <LinearGradient colors={activeGradient} style={styles.gradientFill} />
            {/* 上半分に白の透過グラデーションを重ねて金属的な光沢を出す。 */}
            <LinearGradient
              colors={["rgba(255,255,255,0.55)", "rgba(255,255,255,0.0)"]}
              style={styles.glossFill}
            />
          </>
        )}
        <View style={styles.content}>
          <Ionicons name={icon} size={28} color={active ? activeFgColor : colors.faint} />
          <Text style={[styles.label, active && { color: activeFgColor }]}>{label}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    tile: {
      minWidth: 96,
      minHeight: 88,
      paddingHorizontal: 6,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1.5,
      borderColor: c.border,
      borderRadius: radii.md,
      backgroundColor: c.surface,
      overflow: "hidden",
    },
    content: { alignItems: "center", justifyContent: "center", gap: 8 },
    gradientFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
    glossFill: { position: "absolute", top: 0, left: 0, right: 0, height: "50%" },
    label: { fontSize: 13, fontWeight: "600", color: c.sub },
    disabled: { opacity: 0.5 },
  }),
);
