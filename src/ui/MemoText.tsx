import { useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";

import { COLLAPSED_LINES, isLongText } from "@/domain/longText";
import { LinkedText } from "@/ui/LinkedText";
import { copyText } from "@/ui/openLink";
import { themedStyles } from "@/ui/theme";

/**
 * 改行を保ったメモの表示。長いものは折りたたみ、全文のコピーもできる
 * (docs/specs/follow-up/quality.md VIEW05)。開閉は本文の外のボタンだけで行い、リンクと取り違えない。
 */
export function MemoText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const [open, setOpen] = useState(false);
  if (!isLongText(text)) return <LinkedText style={style} text={text} />;
  return (
    <View>
      <LinkedText style={style} text={text} numberOfLines={open ? undefined : COLLAPSED_LINES} />
      <View style={styles.actions}>
        <Pressable
          style={styles.action}
          onPress={() => setOpen(!open)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <Text style={styles.label}>{open ? "閉じる" : "続きを読む"}</Text>
        </Pressable>
        <Pressable
          style={styles.action}
          onPress={() => void copyText("メモ", text)}
          accessibilityRole="button"
          accessibilityLabel="メモの全文をコピー"
        >
          <Text style={styles.label}>全文をコピー</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 20 },
    action: { minHeight: 48, justifyContent: "center" },
    label: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
  }),
);
