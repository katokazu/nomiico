import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { Stack } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  isEmptyPreset,
  PRESET_LABELS,
  type FormTemplate,
  type PresetKey,
} from "@/domain/formPresets";
import { priceRangeLabel } from "@/domain/priceRange";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { Button } from "@/ui/Button";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { PresetEditor } from "@/ui/PresetEditor";
import { showToast } from "@/ui/Toast";
import { cardSurface, colors, radii, themedStyles } from "@/ui/theme";
import { useDiscardGuard } from "@/ui/useDiscardGuard";
import { useListContext } from "@/ui/useListContext";

/** 登録テンプレートの作成・編集・複製・削除 (docs/specs/follow-up/registration-and-search.md UX02)。 */
export default function FormTemplatesScreen() {
  const insets = useSafeAreaInsets();
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const { isPro } = useListContext();
  const [editing, setEditing] = useState<FormTemplate | null>(null);
  const templates = preferences?.formTemplates ?? [];
  const saved = templates.find(({ id }) => id === editing?.id);
  const dirty = !!editing && JSON.stringify(editing) !== JSON.stringify(saved ?? EMPTY(editing.id));
  useDiscardGuard({ dirty, message: "保存していないテンプレートがあります。" });

  if (!preferences) return <ActivityIndicator style={styles.screen} />;
  const write = (next: FormTemplate[]) =>
    void setPreference("formTemplates", next.length > 0 ? next : undefined);

  const submit = () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name || isEmptyPreset(editing.preset)) {
      Alert.alert(
        "保存できません",
        name ? "エリアや予算など、入れる項目を1つ以上選んでください。" : "名前を入力してください。",
      );
      return;
    }
    const item = { ...editing, name };
    write(saved ? templates.map((old) => (old.id === item.id ? item : old)) : [...templates, item]);
    setEditing(null);
    showToast("テンプレートを保存しました");
  };

  const remove = (template: FormTemplate) =>
    Alert.alert(`「${template.name}」を削除しますか？`, "登録済みのお店は変わりません。", [
      { text: "キャンセル", style: "cancel" },
      {
        text: "削除",
        style: "destructive",
        onPress: () => write(templates.filter(({ id }) => id !== template.id)),
      },
    ]);

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      <Stack.Screen options={{ title: "登録テンプレート" }} />
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {editing ? (
          <>
            <Text style={styles.label}>名前</Text>
            <TextInput
              style={styles.input}
              value={editing.name}
              onChangeText={(name) => setEditing({ ...editing, name })}
              placeholder="例: 会社ランチ"
              placeholderTextColor={colors.faint}
              accessibilityLabel="テンプレートの名前"
              maxLength={30}
            />
            <PresetEditor
              key={editing.id}
              value={editing.preset}
              onChange={(preset) => setEditing((current) => current && { ...current, preset })}
              showLists={isPro}
            />
            <Button label="保存" onPress={submit} />
            <Button label="やめる" variant="secondary" onPress={() => setEditing(null)} />
          </>
        ) : (
          <>
            <Text style={styles.text}>
              用途ごとの組み合わせを作っておくと、登録画面の「テンプレートを使う」からまとめて入れられます。店名・住所・写真・URLは含みません。
            </Text>
            {templates.map((template) => (
              <View key={template.id} style={styles.card}>
                <Pressable
                  style={styles.cardText}
                  onPress={() => setEditing(template)}
                  accessibilityRole="button"
                  accessibilityHint="編集します"
                >
                  <Text style={styles.name}>{template.name}</Text>
                  <Text style={styles.text}>{describe(template)}</Text>
                </Pressable>
                <HeaderMenuButton
                  items={[
                    { icon: "create-outline", label: "編集", onPress: () => setEditing(template) },
                    {
                      icon: "copy-outline",
                      label: "複製",
                      onPress: () =>
                        write([
                          ...templates,
                          {
                            ...template,
                            id: Crypto.randomUUID(),
                            name: `${template.name}のコピー`,
                          },
                        ]),
                    },
                    {
                      icon: "trash-outline",
                      label: "削除",
                      color: colors.danger,
                      onPress: () => remove(template),
                    },
                  ]}
                />
              </View>
            ))}
            {templates.length === 0 && (
              <View style={styles.empty}>
                <Ionicons name="copy-outline" size={32} color={colors.faint} />
                <Text style={styles.text}>まだテンプレートはありません</Text>
              </View>
            )}
            <Button
              label="テンプレートを作る"
              icon="add"
              onPress={() => setEditing(EMPTY(Crypto.randomUUID()))}
            />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingScreen>
  );
}

const EMPTY = (id: string): FormTemplate => ({ id, name: "", preset: {} });

function describe({ preset }: FormTemplate): string {
  return (Object.keys(PRESET_LABELS) as PresetKey[])
    .flatMap((key) => {
      const value = preset[key];
      if (value === undefined || value === "") return [];
      if (Array.isArray(value)) return value.map(({ name }) => name);
      if (key === "priceRange") return [priceRangeLabel(String(value)) ?? String(value)];
      return [key === "memo" ? "メモ" : `${PRESET_LABELS[key]}${value}`];
    })
    .join("・");
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    container: { padding: 16, gap: 14 },
    label: { fontSize: 14, fontWeight: "700", color: c.body },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      padding: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    text: { fontSize: 13, lineHeight: 19, color: c.sub },
    card: { ...cardSurface(c), flexDirection: "row", alignItems: "center", padding: 14 },
    cardText: { flex: 1, gap: 4 },
    name: { fontSize: 16, fontWeight: "700", color: c.ink },
    empty: { alignItems: "center", gap: 8, paddingVertical: 24 },
  }),
);
