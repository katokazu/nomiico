import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageStyle,
  type StyleProp,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RestaurantImage } from "@/ui/RestaurantImage";

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;

/**
 * 画像の全画面表示 (docs/specs/save-and-browse.md C1)。
 * ピンチ・ダブルタップで拡大、ドラッグで移動。閉じると元の画面の位置に戻る。
 */
export function ImageViewer({
  uri,
  visible,
  onClose,
}: {
  uri: string;
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {/* Modal は別の階層に描画されるため、ジェスチャーのルートをここにも置く。 */}
      <GestureHandlerRootView style={styles.backdrop}>
        <ZoomableImage uri={uri} />
        <CloseButton onPress={onClose} />
      </GestureHandlerRootView>
    </Modal>
  );
}

function CloseButton({ onPress }: { onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      style={[styles.close, { top: Math.max(insets.top, 24) + 8 }]}
      onPress={onPress}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel="画像を閉じる"
    >
      <Ionicons name="close" size={26} color="#FFFFFF" />
    </Pressable>
  );
}

function ZoomableImage({ uri }: { uri: string }) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  /** 拡大した分だけ動かせる。画面の外へ見失わないよう端で止める。 */
  const clamp = (value: number, size: number, currentScale: number) => {
    "worklet";
    const limit = (size * (currentScale - 1)) / 2;
    return Math.min(limit, Math.max(-limit, value));
  };
  const reset = () => {
    "worklet";
    scale.set(withTiming(1));
    x.set(withTiming(0));
    y.set(withTiming(0));
  };

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.set(scale.get());
    })
    .onUpdate((event) => {
      const next = Math.min(MAX_SCALE, Math.max(1, startScale.get() * event.scale));
      scale.set(next);
      x.set(clamp(x.get(), width, next));
      y.set(clamp(y.get(), height, next));
    })
    .onEnd(() => {
      if (scale.get() <= 1.02) reset();
    });

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onStart(() => {
      startX.set(x.get());
      startY.set(y.get());
    })
    .onUpdate((event) => {
      x.set(clamp(startX.get() + event.translationX, width, scale.get()));
      y.set(clamp(startY.get() + event.translationY, height, scale.get()));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      if (scale.get() > 1) {
        reset();
        return;
      }
      scale.set(withTiming(DOUBLE_TAP_SCALE));
      // 触れた場所が中央へ寄るように動かす。
      x.set(withTiming(clamp((width / 2 - event.x) * DOUBLE_TAP_SCALE, width, DOUBLE_TAP_SCALE)));
      y.set(withTiming(clamp((height / 2 - event.y) * DOUBLE_TAP_SCALE, height, DOUBLE_TAP_SCALE)));
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan))}>
      <View style={styles.stage} accessible accessibilityRole="image" accessibilityLabel="拡大した画像">
        <Animated.View style={animatedStyle}>
          {/* 縮小読み込みをさせない。スクショの小さい文字を拡大して読めるようにするため。 */}
          <Image source={{ uri }} style={{ width, height }} resizeMode="contain" resizeMethod="scale" />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** タップで全画面表示になる画像。画像が無い・読めないときは通常の代替表示のままにする。 */
export function ViewableImage({
  uri,
  style,
  iconSize,
  onError,
}: {
  uri?: string;
  style: StyleProp<ImageStyle>;
  iconSize?: number;
  onError?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // 読めなかった画像のURI。差し替わったら別の値になるので、判定し直される。
  const [brokenUri, setBrokenUri] = useState<string>();
  const image = (
    <RestaurantImage
      uri={uri}
      style={style}
      iconSize={iconSize}
      onError={() => {
        setBrokenUri(uri);
        onError?.();
      }}
    />
  );
  if (!uri || brokenUri === uri) return image;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="imagebutton"
        accessibilityLabel="画像を大きく表示"
      >
        {image}
      </Pressable>
      <ImageViewer uri={uri} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "#000000" },
  stage: { flex: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  close: {
    position: "absolute",
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
});
