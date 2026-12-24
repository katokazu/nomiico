import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { addPhotos, movePhoto, type RestaurantPhoto } from "@/domain/photos";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { ImageViewer } from "@/ui/ImageViewer";
import { pickImages } from "@/ui/imagePicker";
import { PhotoFocusEditor } from "@/ui/PhotoFocusEditor";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 店舗写真の追加・並べ替え・削除・表示位置 (UX10・QUICK04)。先頭が表紙になる。
 * 写真を押すと、その1枚への操作を選べる。
 */
export function PhotosField({
  photos,
  onChange,
}: {
  photos: RestaurantPhoto[];
  /** 選んでいる間にほかの入力が変わっても巻き戻さないよう、最新の並びから作る関数を渡す。 */
  onChange: (update: (photos: RestaurantPhoto[]) => RestaurantPhoto[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);
  const [editingFocus, setEditingFocus] = useState(false);
  const index = photos.findIndex((photo) => photo.uri === selected);
  const photo = photos[index];

  const pick = async (source: "camera" | "library") => {
    setPicking(true);
    try {
      const uris = await pickImages(source);
      if (uris.length > 0) onChange((current) => addPhotos(current, uris));
    } finally {
      setPicking(false);
    }
  };
  const close = () => {
    setSelected(null);
    setEditingFocus(false);
  };
  const move = (to: number) => onChange((current) => movePhoto(current, index, to));

  return (
    <View style={styles.container}>
      {photos.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="image-outline" size={28} color={colors.faint} />
          <Text style={styles.emptyText}>写真はまだありません</Text>
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
        >
          {photos.map((item, position) => (
            <Pressable
              key={item.uri}
              onPress={() => setSelected(item.uri)}
              accessibilityRole="button"
              accessibilityLabel={`写真${position + 1}枚目${position === 0 ? "、表紙" : ""}`}
              accessibilityHint="拡大・表紙・並べ替え・表示位置・削除を選べます"
            >
              <RestaurantImage uri={item.uri} focus={item} thumbnail style={styles.thumb} />
              {position === 0 && <Text style={styles.badge}>表紙</Text>}
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.actions}>
        <SmallButton
          icon="camera"
          label="撮影"
          disabled={picking}
          onPress={() => void pick("camera")}
        />
        <SmallButton
          icon="images"
          label="写真を追加"
          disabled={picking}
          onPress={() => void pick("library")}
        />
      </View>
      {photos.length > 0 && (
        <Text style={styles.hint}>写真を押すと、表紙や並び順を変えられます</Text>
      )}

      <BottomSheet
        visible={!!photo && !viewing}
        title={photo ? `写真 ${index + 1} / ${photos.length}${index === 0 ? "（表紙）" : ""}` : ""}
        onClose={close}
      >
        {photo && editingFocus ? (
          <PhotoFocusEditor
            photo={photo}
            onSave={(focus) => {
              onChange((current) =>
                current.map((item) => (item.uri === photo.uri ? { ...item, ...focus } : item)),
              );
              setEditingFocus(false);
            }}
            onCancel={() => setEditingFocus(false)}
          />
        ) : photo ? (
          <>
            <RestaurantImage uri={photo.uri} focus={photo} style={styles.preview} />
            <View style={styles.actions}>
              <SmallButton
                icon="expand-outline"
                label="大きく表示"
                onPress={() => setViewing(true)}
              />
              <SmallButton
                icon="crop-outline"
                label="表示位置"
                onPress={() => setEditingFocus(true)}
              />
            </View>
            <View style={styles.actions}>
              <SmallButton
                icon="arrow-back"
                label="前へ"
                disabled={index === 0}
                onPress={() => move(index - 1)}
              />
              <SmallButton
                icon="arrow-forward"
                label="後ろへ"
                disabled={index === photos.length - 1}
                onPress={() => move(index + 1)}
              />
              <SmallButton
                icon="star-outline"
                label="表紙にする"
                disabled={index === 0}
                onPress={() => move(0)}
              />
            </View>
            <Button label="閉じる" variant="secondary" onPress={close} />
            <Pressable
              style={styles.remove}
              onPress={() => {
                close();
                onChange((current) => current.filter((item) => item.uri !== photo.uri));
              }}
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={17} color={colors.danger} />
              <Text style={styles.removeText}>この写真を外す</Text>
            </Pressable>
          </>
        ) : null}
      </BottomSheet>
      {photo && (
        <ImageViewer
          uri={photo.uri}
          uris={photos.map((item) => item.uri)}
          visible={viewing}
          onClose={() => setViewing(false)}
        />
      )}
    </View>
  );
}

function SmallButton({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.button, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={16} color={colors.body} />
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
    empty: {
      height: 120,
      borderRadius: 12,
      backgroundColor: c.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    },
    emptyText: { fontSize: 12, color: c.faint },
    strip: { gap: 8 },
    thumb: { width: 132, height: 132, borderRadius: 12, backgroundColor: c.surfaceAlt },
    badge: {
      position: "absolute",
      left: 6,
      top: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      overflow: "hidden",
      backgroundColor: c.primary,
      color: c.onPrimary,
      fontSize: 11,
      fontWeight: "700",
    },
    preview: { width: "100%", height: 180, borderRadius: 12, backgroundColor: c.surfaceAlt },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    button: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 44,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      backgroundColor: c.surface,
    },
    buttonText: { fontSize: 13, fontWeight: "600", color: c.body },
    disabled: { opacity: 0.4 },
    hint: { fontSize: 12, color: c.faint },
    remove: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      minHeight: 48,
      marginTop: 12,
    },
    removeText: { fontSize: 14, fontWeight: "600", color: c.danger },
  }),
);
