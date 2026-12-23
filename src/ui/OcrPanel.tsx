import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import type { OcrField, OcrFieldValues } from "@/domain/ocrAssist";
import type { OcrState } from "@/services/ocr/useImageOcr";
import { colors, radii, themedStyles } from "@/ui/theme";

/**
 * 画像から読んだ文字を確かめて選ぶ欄 (docs/specs/screenshot-ocr.md O3)。
 * 入力欄の外に置き、読み取り中も入力・保存・戻るを妨げない。
 */
export function OcrPanel({
  state,
  filled,
  current,
  onStart,
  onPick,
}: {
  state: OcrState;
  /** 機械が仮入力した値。 */
  filled: Partial<OcrFieldValues>;
  current: OcrFieldValues;
  onStart: () => void;
  onPick: (field: OcrField, value: string) => void;
}) {
  const [linesOpen, setLinesOpen] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  if (state.status === "idle") {
    return <LinkButton icon="scan-outline" label="画像の文字を読み取る" onPress={onStart} />;
  }
  if (state.status === "running") {
    return (
      <View style={styles.row} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.note}>画像から読み取り中…</Text>
      </View>
    );
  }
  if (state.status === "failed") {
    return (
      <View style={styles.box} accessibilityLiveRegion="polite">
        <Text style={styles.note}>
          読み取れませんでした。手入力するか、あとで整理に保存できます。
        </Text>
        <LinkButton icon="refresh-outline" label="もう一度読み取る" onPress={onStart} />
      </View>
    );
  }

  const { names, addresses, lines } = state.candidates;
  const isFilled = (field: OcrField) =>
    filled[field] !== undefined && filled[field] === current[field];
  return (
    <View style={styles.box}>
      {(isFilled("name") || isFilled("address")) && (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          画像から読み取りました。違っていれば直してください。
        </Text>
      )}
      <Choices label="店名の候補" values={names} selected={current.name} onPick={(v) => onPick("name", v)} />
      <Choices
        label="住所の候補"
        values={addresses}
        selected={current.address}
        onPick={(v) => onPick("address", v)}
      />
      {names.length === 0 && addresses.length === 0 && (
        <Text style={styles.note}>店名や住所らしい文字は見つかりませんでした。</Text>
      )}
      <LinkButton
        icon={linesOpen ? "chevron-up" : "list-outline"}
        label={linesOpen ? "読み取った文字を閉じる" : "読み取った文字から選ぶ"}
        onPress={() => {
          setLinesOpen((open) => !open);
          setLine(null);
        }}
      />
      {linesOpen &&
        lines.map((text) => (
          <View key={text}>
            <Pressable
              style={[styles.line, line === text && styles.lineSelected]}
              onPress={() => setLine((value) => (value === text ? null : text))}
              accessibilityRole="button"
              accessibilityState={{ expanded: line === text }}
            >
              <Text style={styles.lineText}>{text}</Text>
            </Pressable>
            {line === text && (
              <View style={styles.assign}>
                <LinkButton label="店名にする" onPress={() => onPick("name", text)} />
                <LinkButton label="住所にする" onPress={() => onPick("address", text)} />
              </View>
            )}
          </View>
        ))}
    </View>
  );
}

function Choices({
  label,
  values,
  selected,
  onPick,
}: {
  label: string;
  values: string[];
  selected: string;
  onPick: (value: string) => void;
}) {
  if (values.length === 0) return null;
  return (
    <View style={styles.choices}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        {values.map((value) => {
          const on = value === selected;
          return (
            <Pressable
              key={value}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => onPick(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{value}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function LinkButton({
  icon,
  label,
  onPress,
}: {
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.link} onPress={onPress} hitSlop={6} accessibilityRole="button">
      {icon && <Ionicons name={icon} size={17} color={colors.primary} />}
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    box: {
      gap: 10,
      padding: 12,
      borderRadius: radii.sm,
      backgroundColor: c.surfaceAlt,
    },
    note: { fontSize: 13, color: c.sub, lineHeight: 19, flexShrink: 1 },
    choices: { gap: 6 },
    label: { fontSize: 12, fontWeight: "700", color: c.sub },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      borderWidth: 1,
      borderColor: c.primaryBorder,
      borderRadius: 16,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    chipOn: { backgroundColor: c.primarySoft, borderColor: c.primary },
    chipText: { fontSize: 14, color: c.body },
    chipTextOn: { color: c.primaryDark, fontWeight: "700" },
    line: {
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: c.surface,
    },
    lineSelected: { backgroundColor: c.primarySoft },
    lineText: { fontSize: 14, color: c.body },
    assign: { flexDirection: "row", gap: 20, paddingHorizontal: 10, paddingVertical: 4 },
    link: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      paddingVertical: 6,
    },
    linkText: { fontSize: 14, fontWeight: "700", color: c.primary },
  }),
);
