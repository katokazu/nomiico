import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import type { DuplicateCandidate } from "@/services/registration/registration";
import type { Restaurant } from "@/domain/models";
import { Modal } from "@/ui/AppModal";
import { formatDate } from "@/ui/dateLabels";
import { Button } from "@/ui/Button";
import { radii, themedStyles } from "@/ui/theme";

/**
 * 登録済みかもしれない店の確認 (docs/specs/save-and-browse.md A2)。
 * 自動ではまとめず、住所・登録日を見比べて本人が選ぶ。
 */
export function DuplicateSheet({
  candidates,
  onAppend,
  onSaveAnyway,
  onClose,
}: {
  candidates: DuplicateCandidate[];
  onAppend: (restaurant: Restaurant) => void;
  onSaveAnyway: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>すでに登録済みかもしれません</Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {candidates.map(({ restaurant, reason, sameAddress }) => (
              <View key={restaurant.id} style={styles.card}>
                <Text style={styles.reason}>
                  {reason === "url" ? "同じURL" : sameAddress ? "同じ店名・同じ住所" : "同じ店名"}
                  {restaurant.archived ? "・アーカイブ中" : ""}
                </Text>
                <Text style={styles.name}>{restaurant.name}</Text>
                <Text style={styles.sub}>{restaurant.address ?? "住所は未登録"}</Text>
                <Text style={styles.sub}>{formatDate(restaurant.createdAt)} に登録</Text>
                <Button
                  label="このお店に情報を追加"
                  variant="secondary"
                  onPress={() => onAppend(restaurant)}
                />
              </View>
            ))}
          </ScrollView>
          <Button label="別のお店として保存" onPress={onSaveAnyway} />
          <Pressable style={styles.cancel} onPress={onClose} accessibilityRole="button">
            <Text style={styles.cancelText}>入力に戻る</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "center", padding: 20 },
    sheet: {
      maxHeight: "85%",
      gap: 14,
      padding: 18,
      borderRadius: radii.lg,
      backgroundColor: c.surface,
    },
    title: { fontSize: 18, fontWeight: "800", color: c.ink },
    list: { flexGrow: 0 },
    listContent: { gap: 12 },
    card: {
      gap: 5,
      padding: 14,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    reason: { fontSize: 12, fontWeight: "700", color: c.primaryDark },
    name: { fontSize: 17, fontWeight: "700", color: c.ink },
    sub: { fontSize: 13, color: c.sub, lineHeight: 19 },
    cancel: { minHeight: 44, alignItems: "center", justifyContent: "center" },
    cancelText: { fontSize: 14, fontWeight: "700", color: c.sub },
  }),
);
