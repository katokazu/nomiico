import { Stack, router } from "expo-router";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  DEFAULT_FORM_LAYOUT,
  formSectionLabel,
  isEmptyPreset,
  REQUIRED_SECTION,
  resolveFormLayout,
  type FormSection,
  type FormSectionMode,
} from "@/domain/formPresets";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { CriteriaChip } from "@/ui/CriteriaFields";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { PresetEditor } from "@/ui/PresetEditor";
import { ReorderList } from "@/ui/ReorderList";
import { themedStyles } from "@/ui/theme";
import { useListContext } from "@/ui/useListContext";

const MODES: { mode: FormSectionMode; label: string }[] = [
  { mode: "open", label: "表示" },
  { mode: "folded", label: "詳しい項目" },
  { mode: "hidden", label: "非表示" },
];

/** 登録画面のカスタマイズ (docs/specs/follow-up/registration-and-search.md UX01・UX02)。 */
export default function FormSettingsScreen() {
  const insets = useSafeAreaInsets();
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const { isPro } = useListContext();
  if (!preferences) return <ActivityIndicator style={styles.loading} />;

  const layout = resolveFormLayout(preferences.formLayout);
  const save = (next: FormSection[]) => void setPreference("formLayout", next);
  const names = (mode: FormSectionMode) =>
    layout.filter((section) => section.mode === mode).map(({ id }) => formSectionLabel(id));

  const reset = () =>
    Alert.alert(
      "標準に戻しますか？",
      "項目の並びと初期値を戻します。テンプレートとお店の情報は残ります。",
      [
        { text: "キャンセル", style: "cancel" },
        {
          text: "標準に戻す",
          onPress: () => {
            void setPreference("formLayout", undefined);
            void setPreference("formDefaults", undefined);
          },
        },
      ],
    );

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      <Stack.Screen options={{ title: "登録画面のカスタマイズ" }} />
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Button
          label="登録テンプレート"
          icon="copy-outline"
          variant="secondary"
          onPress={() => router.push("/form-templates")}
        />

        <Text style={styles.title}>項目の並びと表示</Text>
        <Text style={styles.text}>
          左の持ち手を押し続けて動かすか、矢印で並べ替えます。非表示にしても入力済みの内容は消えず、登録画面の「すべて表示」で編集できます。
        </Text>
        <ReorderList
          items={layout}
          label={({ id }) => formSectionLabel(id)}
          onMove={(from, to) => {
            const next = [...layout];
            next.splice(to, 0, ...next.splice(from, 1));
            save(next);
          }}
          renderItem={(section) => (
            <View style={styles.section}>
              <Text style={styles.name}>{formSectionLabel(section.id)}</Text>
              {section.id === REQUIRED_SECTION ? (
                <Text style={styles.text}>必須のため、いつも表示します</Text>
              ) : (
                <View style={styles.chips}>
                  {MODES.map(({ mode, label }) => (
                    <CriteriaChip
                      key={mode}
                      label={label}
                      selected={section.mode === mode}
                      onPress={() =>
                        save(
                          layout.map((item) => (item.id === section.id ? { ...item, mode } : item)),
                        )
                      }
                    />
                  ))}
                </View>
              )}
            </View>
          )}
        />

        <Text style={styles.title}>見本</Text>
        <View
          style={styles.preview}
          accessible
          accessibilityLabel={`登録画面の見本。${names("open").join("、")}`}
        >
          {names("open").map((name) => (
            <View key={name} style={styles.previewRow}>
              <Text style={styles.previewText}>{name}</Text>
            </View>
          ))}
          {names("folded").length > 0 && (
            <Text style={styles.text}>▸ 詳しい項目：{names("folded").join("、")}</Text>
          )}
          {names("hidden").length > 0 && (
            <Text style={styles.text}>すべて表示で出る：{names("hidden").join("、")}</Text>
          )}
        </View>

        <Text style={styles.title}>初期値</Text>
        <Text style={styles.text}>
          新しく登録するとき、空いている項目に入ります。共有や貼り付けの内容、テンプレートがあればそちらを優先します。
        </Text>
        <PresetEditor
          value={preferences.formDefaults ?? {}}
          onChange={(value) =>
            void setPreference("formDefaults", isEmptyPreset(value) ? undefined : value)
          }
          showLists={isPro}
        />

        {(layout !== DEFAULT_FORM_LAYOUT || !!preferences.formDefaults) && (
          <Button label="標準に戻す" variant="secondary" icon="refresh" onPress={reset} />
        )}
      </ScrollView>
    </KeyboardAvoidingScreen>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1 },
    screen: { flex: 1 },
    container: { padding: 16, gap: 14 },
    title: { fontSize: 17, fontWeight: "800", color: c.ink, marginTop: 8 },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    section: { gap: 6 },
    name: { fontSize: 15, fontWeight: "700", color: c.ink },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    preview: {
      padding: 14,
      gap: 8,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceAlt,
    },
    previewRow: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: c.surface,
    },
    previewText: { fontSize: 13, color: c.body },
  }),
);
