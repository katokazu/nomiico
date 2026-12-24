import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { enableNotificationsFromPrompt } from "@/services/notifications/runtime";
import { useNotificationPromptStore } from "@/state/notificationPromptStore";
import { Modal } from "@/ui/AppModal";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 初回保存後の文脈付き通知許可シート (docs/specs/resurfacing.md,
 * mockups/detail-input-settings.html「通知の許可は」)。
 * 「あとで」は deferred を記録して再提示しない。設定画面からいつでもオンにできる。
 */
export function NotificationPermissionSheet() {
  const visible = useNotificationPromptStore((state) => state.visible);
  const close = useNotificationPromptStore((state) => state.close);
  const [busy, setBusy] = useState(false);

  const enable = async () => {
    setBusy(true);
    try {
      await enableNotificationsFromPrompt();
    } finally {
      setBusy(false);
      close();
    }
  };

  const later = async () => {
    close();
    await localSqliteRepository.settings.setNotifPermission("deferred");
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={later}>
      <Pressable style={styles.backdrop} onPress={later} />
      <View style={styles.sheet}>
        <View style={styles.iconBubble}>
          <Ionicons name="notifications-outline" size={28} color={colors.primary} />
        </View>
        <Text style={styles.title}>埋もれる前に、そっと思い出す？</Text>
        <Text style={styles.body}>
          保存した店は放っておくと埋もれがち。「まだ行きたい？」と行動のきっかけだけ通知します。整理や入力は求めません。
        </Text>
        <View style={styles.example}>
          <Ionicons name="chatbubble-ellipses-outline" size={16} color={colors.sub} />
          <Text style={styles.exampleText}>「143日前に保存した焼鳥屋、まだ行きたい？」</Text>
        </View>
        <Button
          label={busy ? "設定中..." : "通知をオンにする"}
          icon="notifications"
          onPress={enable}
          disabled={busy}
        />
        <Pressable onPress={later} disabled={busy} style={styles.later}>
          <Text style={styles.laterText}>あとで（設定でいつでも）</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.backdrop },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 24,
      paddingBottom: 36,
      gap: 14,
    },
    iconBubble: {
      alignSelf: "center",
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.primarySoft,
    },
    title: { fontSize: 18, fontWeight: "800", color: c.ink, textAlign: "center" },
    body: { fontSize: 14, lineHeight: 21, color: c.body, textAlign: "center" },
    example: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: c.surfaceAlt,
      borderRadius: 10,
      padding: 12,
    },
    exampleText: { flex: 1, fontSize: 13, color: c.body },
    later: { alignItems: "center", paddingVertical: 6 },
    laterText: { fontSize: 14, color: c.sub, fontWeight: "600" },
  }),
);
