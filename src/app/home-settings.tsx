import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  canHideHomeSection,
  DEFAULT_HOME_LAYOUT,
  homeSectionLabel,
  resolveHomeLayout,
  type HomeSection,
} from "@/domain/homeLayout";
import type { AppPreferences } from "@/domain/models";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { ReorderList } from "@/ui/ReorderList";
import { colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useDiscardGuard } from "@/ui/useDiscardGuard";

/** ホームの並びと表示 (docs/specs/follow-up/pins-and-personalization.md PLUS02)。 */
export default function HomeSettingsScreen() {
  const preferences = usePreferences();
  if (!preferences) return <ActivityIndicator style={styles.loading} />;
  return <HomeSettings saved={preferences.homeLayout} />;
}

const same = (a: HomeSection[], b: HomeSection[]) => JSON.stringify(a) === JSON.stringify(b);

function HomeSettings({ saved }: { saved: AppPreferences["homeLayout"] }) {
  const insets = useSafeAreaInsets();
  const setPreference = useSetPreference();
  const [baseline] = useState(() => resolveHomeLayout(saved));
  const [layout, setLayout] = useState(baseline);
  const leave = useDiscardGuard({
    dirty: !same(layout, baseline),
    message: "ホームの変更を保存していません。",
  });

  const save = async () => {
    await setPreference("homeLayout", same(layout, DEFAULT_HOME_LAYOUT) ? undefined : layout);
    leave(() => {
      router.back();
      showToast("ホームの表示を変えました");
    });
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.text}>
        左の持ち手を押し続けて動かすか、矢印で並べ替えます。「今日の一店」と「気分で選ぶ」は、どちらか1つを必ず残します。
      </Text>
      <ReorderList
        items={layout}
        label={({ id }) => homeSectionLabel(id)}
        onMove={(from, to) => {
          const next = [...layout];
          next.splice(to, 0, ...next.splice(from, 1));
          setLayout(next);
        }}
        renderItem={({ id, visible }) => (
          <View style={styles.row}>
            <Text style={styles.name}>{homeSectionLabel(id)}</Text>
            <Switch
              value={visible}
              disabled={visible && !canHideHomeSection(layout, id)}
              onValueChange={(next) =>
                setLayout(layout.map((item) => (item.id === id ? { id, visible: next } : item)))
              }
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
              accessibilityLabel={`${homeSectionLabel(id)}を表示`}
            />
          </View>
        )}
      />
      <Button
        label="ショートカットを作る・並べ替える"
        icon="flash-outline"
        variant="secondary"
        onPress={() => router.push("/shortcuts")}
      />

      <Text style={styles.title}>プレビュー</Text>
      <View style={styles.preview}>
        {layout
          .filter(({ visible }) => visible)
          .map(({ id }) => (
            <View key={id} style={[styles.block, id === "today" && styles.blockTall]}>
              <Text style={styles.blockText}>{homeSectionLabel(id)}</Text>
            </View>
          ))}
      </View>
      <Text style={styles.text}>中身がない項目は、ホームに出ません。</Text>

      <Button label="保存" onPress={() => void save()} disabled={same(layout, baseline)} />
      <Button label="キャンセル" variant="secondary" onPress={() => leave(() => router.back())} />
      {!same(layout, DEFAULT_HOME_LAYOUT) && (
        <Button
          label="標準に戻す"
          icon="refresh"
          variant="secondary"
          onPress={() => setLayout(DEFAULT_HOME_LAYOUT)}
        />
      )}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1 },
    container: { padding: 16, gap: 14 },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, marginTop: 8 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    name: { flex: 1, fontSize: 15, fontWeight: "700", color: c.ink },
    preview: {
      padding: 12,
      gap: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.background,
    },
    block: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    blockTall: { minHeight: 72, justifyContent: "center" },
    blockText: { fontSize: 13, fontWeight: "600", color: c.body },
  }),
);
