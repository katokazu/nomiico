import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { BACKUP_REMINDER_SNOOZE_DAYS } from "@/config/backup";
import { localSqliteRepository } from "@/data/sqlite";
import {
  loadBackupReminder,
  setBackupReminderEnabled,
  snoozeBackupReminder,
} from "@/services/backupReminder";
import { rescheduleReminders } from "@/services/notifications/runtime";
import { cardSurface, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/** バックアップの案内 (docs/specs/follow-up/data-protection.md SAFE04)。通知を許可していなくても出る。 */
export function BackupReminderCard() {
  const queryClient = useQueryClient();
  const { data: message } = useQuery({
    queryKey: ["backupReminder"],
    queryFn: async () => {
      const plan = await loadBackupReminder(localSqliteRepository);
      return plan && plan.dueAt <= new Date() ? plan.message : null;
    },
  });
  if (!message) return null;

  const change = (run: () => Promise<void>, done: string) =>
    void run()
      .then(async () => {
        showToast(done);
        await queryClient.invalidateQueries({ queryKey: ["preferences"] });
        await queryClient.invalidateQueries({ queryKey: ["backupReminder"] });
        await rescheduleReminders();
      })
      .catch(() => showToast("変更できませんでした。もう一度お試しください"));

  return (
    <View style={styles.card}>
      <Text style={styles.title}>バックアップしませんか？</Text>
      <Text style={styles.body}>{message}</Text>
      <View style={styles.actions}>
        <Action label="今行う" onPress={() => router.push("/data-io")} />
        <Action
          label="後で"
          onPress={() =>
            change(
              () => snoozeBackupReminder(localSqliteRepository),
              `${BACKUP_REMINDER_SNOOZE_DAYS}日後にまたお知らせします`,
            )
          }
        />
        <Action
          label="停止"
          onPress={() =>
            change(
              () => setBackupReminderEnabled(localSqliteRepository, false),
              "案内を止めました。設定から再開できます",
            )
          }
        />
      </View>
    </View>
  );
}

function Action({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.action} onPress={onPress} accessibilityRole="button">
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 6 },
    title: { fontSize: 14, fontWeight: "800", color: c.ink },
    body: { fontSize: 13, lineHeight: 19, color: c.sub },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    action: { minHeight: 48, justifyContent: "center", paddingHorizontal: 14 },
    actionLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
