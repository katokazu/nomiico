import { Ionicons } from "@expo/vector-icons";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { colors, themedStyles } from "@/ui/theme";

/**
 * 並べ替えのできる縦の一覧。左の持ち手のドラッグか、上下のボタンで動かす。
 * 件数の少ない設定用で、行の高さは中身に任せる。
 */
export function ReorderList<T extends { id: string }>({
  items,
  label,
  onMove,
  renderItem,
}: {
  items: T[];
  /** 読み上げに使う、その行の名前。 */
  label: (item: T) => string;
  onMove: (from: number, to: number) => void;
  renderItem: (item: T, index: number) => ReactNode;
}) {
  const heights = useRef<number[]>([]);
  const [target, setTarget] = useState<{ from: number; to: number } | null>(null);

  const targetOf = (from: number, distance: number) => {
    let to = from;
    let rest = Math.abs(distance);
    const step = distance > 0 ? 1 : -1;
    for (let next = from + step; next >= 0 && next < items.length; next += step) {
      const height = heights.current[next] ?? 56;
      if (rest < height / 2) break;
      rest -= height;
      to = next;
    }
    return to;
  };

  return (
    <View style={styles.list}>
      {items.map((item, index) => (
        <Row
          key={item.id}
          name={label(item)}
          first={index === 0}
          last={index === items.length - 1}
          marker={
            target && target.to === index && target.from !== index
              ? target.to > target.from
                ? "below"
                : "above"
              : undefined
          }
          onHeight={(height) => (heights.current[index] = height)}
          onDrag={(distance) => {
            const to = targetOf(index, distance);
            setTarget((current) =>
              current?.from === index && current.to === to ? current : { from: index, to },
            );
          }}
          onDrop={(distance) => {
            setTarget(null);
            const to = targetOf(index, distance);
            if (to !== index) onMove(index, to);
          }}
          onStep={(step) => onMove(index, index + step)}
        >
          {renderItem(item, index)}
        </Row>
      ))}
    </View>
  );
}

function Row({
  name,
  first,
  last,
  marker,
  onHeight,
  onDrag,
  onDrop,
  onStep,
  children,
}: {
  name: string;
  first: boolean;
  last: boolean;
  marker?: "above" | "below";
  onHeight: (height: number) => void;
  onDrag: (distance: number) => void;
  onDrop: (distance: number) => void;
  onStep: (step: number) => void;
  children: ReactNode;
}) {
  const offset = useSharedValue(0);
  const dragging = useSharedValue(false);
  // 画面のスクロールと取り合わないよう、少し押し続けてから動き始める。
  const pan = Gesture.Pan()
    .activateAfterLongPress(150)
    .onStart(() => dragging.set(true))
    .onUpdate((event) => {
      offset.set(event.translationY);
      scheduleOnRN(onDrag, event.translationY);
    })
    .onFinalize((event) => {
      if (dragging.get()) scheduleOnRN(onDrop, event.translationY);
      dragging.set(false);
      offset.set(0);
    });
  const animated = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }],
    zIndex: dragging.get() ? 1 : 0,
    opacity: dragging.get() ? 0.9 : 1,
  }));
  return (
    <Animated.View
      style={[
        styles.row,
        marker === "above" && styles.above,
        marker === "below" && styles.below,
        animated,
      ]}
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
    >
      <GestureDetector gesture={pan}>
        {/* 読み上げの利用者は、右の上下ボタンで動かせる。 */}
        <View style={styles.handle} accessible={false} importantForAccessibility="no">
          <Ionicons name="reorder-three-outline" size={24} color={colors.sub} />
        </View>
      </GestureDetector>
      <View style={styles.content}>{children}</View>
      <StepButton
        icon="arrow-up"
        label={`${name}を上へ`}
        disabled={first}
        onPress={() => onStep(-1)}
      />
      <StepButton
        icon="arrow-down"
        label={`${name}を下へ`}
        disabled={last}
        onPress={() => onStep(1)}
      />
    </Animated.View>
  );
}

function StepButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "arrow-up" | "arrow-down";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.step, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={20} color={colors.body} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    list: { gap: 8 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 56,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.surface,
    },
    above: { borderTopWidth: 3, borderTopColor: c.primary },
    below: { borderBottomWidth: 3, borderBottomColor: c.primary },
    handle: { width: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
    content: { flex: 1, paddingVertical: 8 },
    step: { width: 40, height: 48, alignItems: "center", justifyContent: "center" },
    disabled: { opacity: 0.25 },
  }),
);
