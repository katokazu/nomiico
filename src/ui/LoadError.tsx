import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/ui/Button";
import { themedStyles } from "@/ui/theme";

/** 読み込みに失敗したときの表示。0件と区別し、その場でやり直せる (docs/specs/choice-and-visit.md U5)。 */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      <Text style={styles.text}>読み込めませんでした。データは消えていません。</Text>
      <Button label="再試行" variant="secondary" onPress={onRetry} />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 14, justifyContent: "center" },
    text: { fontSize: 14, color: c.sub, textAlign: "center", lineHeight: 21 },
  }),
);
