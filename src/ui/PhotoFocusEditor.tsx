import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Image, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import { CENTER, clampFocus, type RestaurantPhoto } from "@/domain/photos";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { colors, themedStyles } from "@/ui/theme";

const STEP = 0.1;
type Focus = Pick<RestaurantPhoto, "focusX" | "focusY">;

/** 一覧・カードで見せる位置を決める (QUICK04)。写真全体の上の印を、ドラッグか矢印で動かす。 */
export function PhotoFocusEditor({
  photo,
  onSave,
  onCancel,
}: {
  photo: RestaurantPhoto;
  onSave: (focus: Focus) => void;
  onCancel: () => void;
}) {
  const [focus, setFocus] = useState<Focus>({ focusX: photo.focusX, focusY: photo.focusY });
  const [ratio, setRatio] = useState(4 / 3);
  useEffect(() => {
    let active = true;
    Image.getSize(
      photo.uri,
      (width, height) => active && width > 0 && height > 0 && setRatio(width / height),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [photo.uri]);
  const [frame, setFrame] = useState({ width: 1, height: 1 });
  const place = (x: number, y: number) =>
    setFocus({ focusX: clampFocus(x / frame.width), focusY: clampFocus(y / frame.height) });
  const move = (x: number, y: number) =>
    setFocus((current) => ({
      focusX: clampFocus(current.focusX + x),
      focusY: clampFocus(current.focusY + y),
    }));
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: ({ nativeEvent }) => place(nativeEvent.locationX, nativeEvent.locationY),
    onPanResponderMove: ({ nativeEvent }) => place(nativeEvent.locationX, nativeEvent.locationY),
  });

  return (
    <View style={styles.container}>
      <Text style={styles.text}>
        切り抜くときに見せたい所を、なぞるか矢印で選んでください。大きく表示するときは全体が見えます。
      </Text>
      {/* 枠の中の子に触れると座標の基準がずれるので、枠だけが触れるようにする。 */}
      <View
        style={[styles.stage, { aspectRatio: ratio }]}
        onLayout={({ nativeEvent }) => setFrame(nativeEvent.layout)}
        {...pan.panHandlers}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image source={{ uri: photo.uri }} style={styles.whole} resizeMode="contain" />
          <View
            style={[styles.mark, { left: `${focus.focusX * 100}%`, top: `${focus.focusY * 100}%` }]}
          />
        </View>
      </View>
      <View style={styles.pad}>
        <Arrow icon="arrow-back" label="左へ" onPress={() => move(-STEP, 0)} />
        <Arrow icon="arrow-up" label="上へ" onPress={() => move(0, -STEP)} />
        <Arrow icon="arrow-down" label="下へ" onPress={() => move(0, STEP)} />
        <Arrow icon="arrow-forward" label="右へ" onPress={() => move(STEP, 0)} />
        <Pressable
          style={styles.center}
          onPress={() => setFocus({ focusX: CENTER, focusY: CENTER })}
          accessibilityRole="button"
        >
          <Text style={styles.centerText}>中央に戻す</Text>
        </Pressable>
      </View>
      <Text style={styles.label}>見本（一覧・カード）</Text>
      <View style={styles.samples}>
        <RestaurantImage uri={photo.uri} focus={focus} style={styles.square} />
        <RestaurantImage uri={photo.uri} focus={focus} style={styles.card} />
      </View>
      <View style={styles.buttons}>
        <View style={styles.flex}>
          <Button label="やめる" variant="secondary" onPress={onCancel} />
        </View>
        <View style={styles.flex}>
          <Button label="この位置にする" onPress={() => onSave(focus)} />
        </View>
      </View>
    </View>
  );
}

function Arrow({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={styles.arrow}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`見せる位置を${label}`}
    >
      <Ionicons name={icon} size={20} color={colors.body} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 12 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    label: { fontSize: 13, fontWeight: "700", color: c.body },
    stage: {
      maxHeight: 260,
      maxWidth: "100%",
      alignSelf: "center",
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: c.surfaceAlt,
    },
    whole: { width: "100%", height: "100%" },
    mark: {
      position: "absolute",
      width: 32,
      height: 32,
      marginLeft: -16,
      marginTop: -16,
      borderRadius: 16,
      borderWidth: 4,
      borderColor: "#FFFFFF",
      backgroundColor: "rgba(217,72,43,0.75)",
    },
    pad: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
    arrow: {
      width: 48,
      height: 48,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: "center",
      justifyContent: "center",
    },
    center: { minHeight: 48, justifyContent: "center", paddingHorizontal: 10 },
    centerText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    samples: { flexDirection: "row", alignItems: "center", gap: 12 },
    square: { width: 72, height: 72, borderRadius: 10 },
    card: { flex: 1, height: 110, borderRadius: 10 },
    buttons: { flexDirection: "row", gap: 10 },
    flex: { flex: 1 },
  }),
);
