import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { pickImageFromCamera, pickImageFromLibrary } from "@/ui/imagePicker";
import { colors, radii, themedStyles } from "@/ui/theme";

interface RestaurantRegistrationActionsProps {
  title?: string;
}

/**
 * お店を登録する共通の入口。何も分からなくても残せる「とりあえず保存」を先頭に置き、
 * 店名が分かっているときの3つ(撮影・画像・手入力)を1行にまとめる。
 */
export function RestaurantRegistrationActions({ title }: RestaurantRegistrationActionsProps) {
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);

  const startFromPicker = async (picker: () => Promise<string | null>) => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    try {
      const uri = await picker();
      if (uri) {
        router.push({
          pathname: "/restaurant-form",
          params: { thumbnailUrl: uri, sourceType: "screenshot" },
        });
      }
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };

  return (
    <View style={styles.container}>
      {!!title && <Text style={styles.title}>{title}</Text>}
      <Pressable
        style={({ pressed }) => [styles.quick, pressed && styles.pressed]}
        onPress={() => router.push("/draft-form" as never)}
        disabled={picking}
        accessibilityRole="button"
      >
        <Ionicons name="flash-outline" size={22} color={colors.primary} />
        <View style={styles.quickText}>
          <Text style={styles.quickLabel}>とりあえず保存</Text>
          <Text style={styles.quickCaption}>メモ・画像・URLだけでOK</Text>
        </View>
      </Pressable>
      <View style={styles.row}>
        <Entry
          icon="camera-outline"
          label="撮影"
          description="カメラで撮影して登録"
          onPress={() => startFromPicker(pickImageFromCamera)}
          disabled={picking}
        />
        <Entry
          icon="images-outline"
          label="画像から"
          description="保存済み画像から登録"
          onPress={() => startFromPicker(pickImageFromLibrary)}
          disabled={picking}
        />
        <Entry
          icon="create-outline"
          label="手入力"
          description="店名を入力して登録"
          onPress={() => router.push("/restaurant-form")}
          disabled={picking}
        />
      </View>
    </View>
  );
}

function Entry({
  icon,
  label,
  description,
  onPress,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  description: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.entry, pressed && styles.pressed, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={description}
    >
      <Ionicons name={icon} size={18} color={colors.primary} />
      <Text style={styles.entryLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 10 },
    title: { fontSize: 16, fontWeight: "800", color: c.ink },
    quick: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: radii.md,
      borderWidth: 1.5,
      borderColor: c.primaryBorder,
      backgroundColor: c.primarySoft,
    },
    quickText: { flex: 1, gap: 2 },
    quickLabel: { fontSize: 16, fontWeight: "800", color: c.primaryDark },
    quickCaption: { fontSize: 12, color: c.sub },
    row: { flexDirection: "row", gap: 8 },
    entry: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      // 折り返しを許すと行のまとまりが上に寄るため、まとまりごと中央に置く。
      alignContent: "center",
      gap: 6,
      paddingVertical: 8,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    entryLabel: { fontSize: 13, fontWeight: "700", color: c.body, textAlign: "center" },
    pressed: { opacity: 0.7 },
    disabled: { opacity: 0.5 },
  }),
);
