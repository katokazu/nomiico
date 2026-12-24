import { useEffect, useState } from "react";
import { StyleSheet, View, type DimensionValue } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { useReduceMotion } from "@/state/useReduceMotion";
import { cardSurface, themedStyles } from "@/ui/theme";

/** これより早く読み終わるときは枠を出さず、ちらつかせない。 */
const SHOW_AFTER_MS = 200;

/**
 * 初めて読み込む間に出す、実際の表示に近い枠 (docs/specs/follow-up/quality.md PERF04)。
 * 0件や失敗の表示とは別に使う。読み上げには「読み込み中」と1回だけ伝える。
 */
export function Skeleton({ kind, count = 4 }: { kind: "row" | "hero" | "detail"; count?: number }) {
  const [shown, setShown] = useState(false);
  const reduceMotion = useReduceMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!shown || reduceMotion) return;
    opacity.set(withRepeat(withTiming(0.5, { duration: 800 }), -1, true));
    return () => {
      cancelAnimation(opacity);
      opacity.set(1);
    };
  }, [shown, reduceMotion, opacity]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (!shown) return null;
  return (
    <Animated.View
      style={[styles.list, kind === "detail" && styles.detail, pulse]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="読み込み中"
      accessibilityLiveRegion="polite"
    >
      {kind === "row" &&
        Array.from({ length: count }, (_, index) => (
          <View key={index} style={styles.row}>
            <View style={styles.thumbnail} />
            <View style={styles.lines}>
              <Line width="70%" />
              <Line width="45%" />
            </View>
          </View>
        ))}
      {kind !== "row" && (
        <>
          <View style={kind === "hero" ? styles.hero : styles.photo} />
          <Line width="60%" />
          <Line width="85%" />
          <Line width="40%" />
        </>
      )}
    </Animated.View>
  );
}

function Line({ width }: { width: DimensionValue }) {
  return <View style={[styles.line, { width }]} />;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    list: { gap: 10 },
    detail: { padding: 20, gap: 14 },
    row: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 14,
      borderRadius: 12,
    },
    thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: c.surfaceAlt },
    lines: { flex: 1, gap: 10 },
    line: { height: 14, borderRadius: 7, backgroundColor: c.surfaceAlt },
    hero: { height: 260, borderRadius: 20, backgroundColor: c.surfaceAlt },
    photo: { height: 200, borderRadius: 16, backgroundColor: c.surfaceAlt },
  }),
);
