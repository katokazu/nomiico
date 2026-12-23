import { Ionicons } from "@expo/vector-icons";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import {
  deleteUnusedImages,
  findUnusedImages,
  formatBytes,
  type StoredImage,
} from "@/services/media/unusedImages";
import { useSingleMutation } from "@/state/useSingleMutation";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

const loadReferences = () => localSqliteRepository.images.listAll();

/** 設定の「使っていない画像の整理」 (docs/specs/choice-and-visit.md U7)。調べて、確認してから消す。 */
export function UnusedImagesRow() {
  const deleteMutation = useSingleMutation<{ count: number; size: number }, StoredImage[]>({
    mutationFn: (images) => deleteUnusedImages(images, loadReferences),
    onSuccess: ({ count, size }) =>
      showToast(
        count > 0 ? `${count}枚を削除しました（${formatBytes(size)}）` : "削除した画像はありません",
      ),
    onError: () => showToast("画像を整理できませんでした。何も削除していません"),
  });
  const scanMutation = useSingleMutation({
    mutationFn: () => findUnusedImages(loadReferences),
    onSuccess: (images) => {
      if (images.length === 0) {
        Alert.alert("使っていない画像はありません");
        return;
      }
      const size = images.reduce((total, image) => total + image.size, 0);
      Alert.alert(
        "使っていない画像を削除しますか？",
        `${images.length}枚・約${formatBytes(size)}。お店・訪問の記録・「あとで整理」で使っている画像は消えません。端末の写真アプリの元の写真もそのままです。削除した画像は戻せません。`,
        [
          { text: "キャンセル", style: "cancel" },
          { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate(images) },
        ],
      );
    },
    onError: () => showToast("画像を調べられませんでした。もう一度お試しください"),
  });
  const busy = scanMutation.isPending || deleteMutation.isPending;

  return (
    <Pressable
      style={styles.row}
      onPress={() => scanMutation.mutate()}
      disabled={busy}
      accessibilityRole="button"
    >
      <Ionicons name="images-outline" size={20} color={colors.sub} />
      <View style={styles.text}>
        <Text style={styles.label}>使っていない画像の整理</Text>
        <Text style={styles.hint}>
          {busy ? "調べています..." : "差し替えや削除で残った画像を消して、容量を空けます"}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    text: { flex: 1, gap: 2 },
    label: { fontSize: 15, fontWeight: "600", color: c.ink },
    hint: { fontSize: 12, color: c.sub, lineHeight: 17 },
  }),
);
