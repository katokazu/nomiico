import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { pickImage } from "@/ui/imagePicker";
import { ViewableImage } from "@/ui/ImageViewer";
import { colors, themedStyles } from "@/ui/theme";

interface ImagePickerFieldProps {
  value?: string;
  /** takenOn は写真に記録された撮影日(YYYY-MM-DD)。 */
  onChange: (uri: string | undefined, takenOn?: string) => void;
}

/**
 * 店舗・訪問・下書きの画像の編集フィールド (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * 撮影/ギャラリーから追加・差し替え、削除ができる。タップで全画面に広げて文字を確かめられる。
 */
export function ImagePickerField({ value, onChange }: ImagePickerFieldProps) {
  const [picking, setPicking] = useState(false);

  const pick = async (source: "camera" | "library") => {
    setPicking(true);
    try {
      const picked = await pickImage(source);
      if (picked) {
        onChange(picked.uri, picked.takenOn);
      }
    } finally {
      setPicking(false);
    }
  };

  return (
    <View style={styles.container}>
      {value ? (
        <ViewableImage uri={value} style={styles.preview} iconSize={28} />
      ) : (
        <View style={[styles.preview, styles.placeholder]}>
          <Ionicons name="image-outline" size={28} color={colors.faint} />
          <Text style={styles.placeholderText}>写真はまだありません</Text>
        </View>
      )}
      <View style={styles.actions}>
        <ActionButton
          icon="camera"
          label="撮影"
          disabled={picking}
          onPress={() => pick("camera")}
        />
        <ActionButton
          icon="images"
          label="ギャラリー"
          disabled={picking}
          onPress={() => pick("library")}
        />
        {!!value && (
          <ActionButton
            icon="trash-outline"
            label="削除"
            disabled={picking}
            destructive
            onPress={() => onChange(undefined)}
          />
        )}
      </View>
    </View>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  disabled,
  destructive = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  disabled: boolean;
  destructive?: boolean;
}) {
  const color = destructive ? colors.danger : colors.body;
  return (
    <Pressable
      style={[styles.actionButton, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
    >
      <Ionicons name={icon} size={15} color={color} />
      <Text style={[styles.actionLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
    preview: { width: "100%", height: 180, borderRadius: 12, backgroundColor: c.surfaceAlt },
    placeholder: { alignItems: "center", justifyContent: "center", gap: 6 },
    placeholderText: { fontSize: 12, color: c.faint },
    actions: { flexDirection: "row", gap: 8 },
    actionButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: c.surface,
    },
    actionLabel: { fontSize: 13, fontWeight: "600" },
    disabled: { opacity: 0.5 },
  }),
);
