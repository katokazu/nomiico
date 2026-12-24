import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

import { Modal } from "@/ui/AppModal";
import { themedStyles } from "@/ui/theme";

/** 画面下から出す、見出しと中身だけの小さなシート。背景のタップか戻る操作で閉じる。 */
export function BottomSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="閉じる">
        <Pressable style={styles.sheet} onPress={() => {}} accessible={false}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
    sheet: {
      maxHeight: "80%",
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingTop: 20,
      paddingBottom: 28,
    },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, paddingHorizontal: 20 },
    body: { padding: 20, gap: 12 },
  }),
);
