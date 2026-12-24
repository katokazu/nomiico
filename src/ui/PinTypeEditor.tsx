import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import {
  DEFAULT_PIN_ICON,
  PIN_COLOR_LABELS,
  PIN_COLORS,
  type PinColor,
  type PinType,
} from "@/domain/pins";
import { Button } from "@/ui/Button";
import { PIN_ICONS, pinColor } from "@/ui/pinColors";
import { colors, radii, themedStyles } from "@/ui/theme";

export interface PinTypeDraft {
  name: string;
  color: PinColor;
  icon: string;
}

/** 使い方の例。色の意味は本人が決めるので、押したときだけ名前に入れる。 */
const EXAMPLES: Record<PinColor, string> = {
  red: "今週行く",
  orange: "予約が必要",
  yellow: "気になる",
  green: "デート候補",
  blue: "飲み会候補",
  purple: "特別な日",
  black: "保留",
};

/** ピンの種類の名前・色・形を決める入力欄 (PIN01)。 */
export function PinTypeEditor({
  initial,
  busy,
  onSubmit,
  onCancel,
}: {
  initial?: PinType;
  busy: boolean;
  onSubmit: (draft: PinTypeDraft) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState<PinColor>(initial?.color ?? "red");
  const [icon, setIcon] = useState(initial?.icon ?? DEFAULT_PIN_ICON);

  return (
    <View style={styles.editor}>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={`名前（例: ${EXAMPLES[color]}）`}
        placeholderTextColor={colors.faint}
        accessibilityLabel="ピンの名前"
        maxLength={30}
      />
      {!name.trim() && (
        <Pressable
          onPress={() => setName(EXAMPLES[color])}
          style={styles.example}
          accessibilityRole="button"
        >
          <Text style={styles.exampleLabel}>「{EXAMPLES[color]}」にする</Text>
        </Pressable>
      )}
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="色">
        {PIN_COLORS.map((option) => (
          <Pressable
            key={option}
            style={[styles.choice, option === color && styles.choiceOn]}
            onPress={() => setColor(option)}
            accessibilityRole="radio"
            accessibilityState={{ checked: option === color }}
            accessibilityLabel={PIN_COLOR_LABELS[option]}
          >
            <View style={[styles.dot, { backgroundColor: pinColor(option) }]} />
            <Text style={styles.choiceLabel}>{PIN_COLOR_LABELS[option]}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="形">
        {PIN_ICONS.map((option) => (
          <Pressable
            key={option.name}
            style={[styles.choice, option.name === icon && styles.choiceOn]}
            onPress={() => setIcon(option.name)}
            accessibilityRole="radio"
            accessibilityState={{ checked: option.name === icon }}
            accessibilityLabel={option.label}
          >
            <Ionicons name={option.name} size={20} color={pinColor(color)} />
          </Pressable>
        ))}
      </View>
      <Button
        label={initial ? "保存" : "この種類を追加"}
        onPress={() => onSubmit({ name: name.trim(), color, icon })}
        disabled={busy || !name.trim()}
      />
      <Button label="やめる" variant="secondary" onPress={onCancel} />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    editor: { gap: 12, padding: 12, borderRadius: radii.md, backgroundColor: c.surfaceAlt },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      backgroundColor: c.surface,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      color: c.ink,
    },
    example: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
    exampleLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    choice: {
      minWidth: 44,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingHorizontal: 9,
      borderRadius: radii.sm,
      borderWidth: 2,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    choiceOn: { borderColor: c.ink },
    choiceLabel: { fontSize: 13, fontWeight: "600", color: c.body },
    dot: { width: 16, height: 16, borderRadius: 8 },
  }),
);
