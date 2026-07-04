import { Pressable, StyleSheet, Text, View } from "react-native";

interface StarRatingProps {
  value: number; // 0..5。0は未評価の入力状態で使う
  onChange?: (value: number) => void; // 省略時は表示のみ
  size?: number;
  allowClear?: boolean; // trueなら現在値をもう一度タップで0(未評価)へ戻せる
  symbol?: "star" | "heart"; // 行きたい度=star、お気に入り度=heart
}

const SYMBOLS = {
  star: { on: "★", off: "☆", onColor: "#F59E0B", offColor: "#D1D5DB" },
  heart: { on: "♥", off: "♡", onColor: "#EF4444", offColor: "#D1D5DB" },
} as const;

/** 行きたい度(★)/お気に入り度(♥)の表示/変更 (docs/specs/save-flow.md #保存完了画面, #手動登録編集フォーム)。 */
export function StarRating({
  value,
  onChange,
  size = 24,
  allowClear = false,
  symbol = "star",
}: StarRatingProps) {
  const steps = [1, 2, 3, 4, 5];
  const glyphs = SYMBOLS[symbol];

  const glyph = (step: number) => (
    <Text
      style={{
        fontSize: size,
        color: step <= value ? glyphs.onColor : glyphs.offColor,
      }}
    >
      {step <= value ? glyphs.on : glyphs.off}
    </Text>
  );

  return (
    <View style={styles.row}>
      {steps.map((step) =>
        onChange ? (
          <Pressable
            key={step}
            onPress={() => onChange(allowClear && step === value ? 0 : step)}
            hitSlop={4}
          >
            {glyph(step)}
          </Pressable>
        ) : (
          <View key={step}>{glyph(step)}</View>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 2 },
});
