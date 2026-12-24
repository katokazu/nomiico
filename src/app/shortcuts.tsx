import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { describeShortcut, shortcutNeedsFix, type Shortcut } from "@/domain/shortcuts";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { ReorderList } from "@/ui/ReorderList";
import { shortcutIcon, shortcutTargetLabel } from "@/ui/shortcutLabels";
import { colors, themedStyles } from "@/ui/theme";

/** ショートカットの並べ替え・編集・削除 (docs/specs/follow-up/registration-and-search.md UX03)。 */
export default function ShortcutsScreen() {
  const insets = useSafeAreaInsets();
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const lookups = useCriteriaLookups();
  if (!preferences) return <ActivityIndicator style={styles.loading} />;

  const shortcuts = preferences.shortcuts ?? [];
  const write = (next: Shortcut[]) =>
    void setPreference("shortcuts", next.length > 0 ? next : undefined);
  const remove = (shortcut: Shortcut) =>
    Alert.alert(`「${shortcut.name}」を削除しますか？`, "お店やリストは変わりません。", [
      { text: "キャンセル", style: "cancel" },
      {
        text: "削除",
        style: "destructive",
        onPress: () => write(shortcuts.filter(({ id }) => id !== shortcut.id)),
      },
    ]);

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.text}>
        よく使う条件をホームに置き、1回押すだけで一覧やガチャを開きます。選んでいるリストがあれば、その中から探します。
      </Text>
      <Button
        label="ショートカットを作る"
        icon="add-circle-outline"
        onPress={() => router.push("/shortcut-form")}
      />
      {shortcuts.length === 0 && <Text style={styles.text}>まだショートカットはありません。</Text>}
      <ReorderList
        items={shortcuts}
        label={({ name }) => name}
        onMove={(from, to) => {
          const next = [...shortcuts];
          next.splice(to, 0, ...next.splice(from, 1));
          write(next);
        }}
        renderItem={(shortcut) => (
          <View style={styles.row}>
            <Pressable
              style={styles.main}
              onPress={() =>
                router.push({ pathname: "/shortcut-form", params: { id: shortcut.id } })
              }
              accessibilityRole="button"
              accessibilityHint="編集します"
            >
              <View style={styles.head}>
                <Ionicons name={shortcutIcon(shortcut)} size={16} color={colors.primaryDark} />
                <Text style={styles.name}>{shortcut.name}</Text>
              </View>
              {shortcutNeedsFix(shortcut, lookups) ? (
                <Text style={styles.fix}>要修正：削除したラベルが条件に残っています</Text>
              ) : (
                <Text style={styles.text}>{describeShortcut(shortcut, lookups)}</Text>
              )}
              <Text style={styles.text}>{shortcutTargetLabel(shortcut)}</Text>
            </Pressable>
            <Pressable
              hitSlop={8}
              onPress={() => remove(shortcut)}
              accessibilityRole="button"
              accessibilityLabel={`${shortcut.name}を削除`}
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
            </Pressable>
          </View>
        )}
      />
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1 },
    container: { padding: 16, gap: 14 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    row: { flexDirection: "row", alignItems: "center", gap: 12 },
    main: { flex: 1, gap: 3 },
    head: { flexDirection: "row", alignItems: "center", gap: 6 },
    name: { flex: 1, fontSize: 15, fontWeight: "700", color: c.ink },
    fix: { fontSize: 13, fontWeight: "700", color: c.danger },
  }),
);
