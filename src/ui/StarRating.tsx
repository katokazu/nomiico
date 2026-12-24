import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, View } from "react-native";

import { colors } from "@/ui/theme";

interface StarRatingProps {
  value: number; // 0..5。0は未評価の入力状態で使う
  onChange?: (value: number) => void; // 省略時は表示のみ
  size?: number;
  allowClear?: boolean; // trueなら現在値をもう一度タップで0(未評価)へ戻せる
  symbol?: "star" | "walk"; // 個人的評価=star、行きたい度=walk
}

// 文字グリフ(★)はフォントによって塗りつぶし/白抜きで字幅・字高が変わるため、
// 大きさが一定なIoniconsで描画する。常に5個並べ、値の分だけ塗りつぶす。
// 色はテーマで変わるためトークン名で持ち、描画時にcolorsから解決する。
const SYMBOLS = {
  star: { on: "star", off: "star-outline", onColorKey: "star" },
  walk: { on: "walk", off: "walk-outline", onColorKey: "walk" },
} as const;

/** 行きたい度(walk)/個人的評価(★)の表示/変更 (docs/specs/save-flow.md #保存完了画面, #手動登録編集フォーム)。 */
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
    <Ionicons
      name={step <= value ? glyphs.on : glyphs.off}
      size={size}
      color={step <= value ? colors[glyphs.onColorKey] : colors.ratingOff}
    />
  );

  return (
    <View
      style={styles.row}
      accessible={!onChange}
      accessibilityLabel={onChange ? undefined : value > 0 ? `5段階の${value}` : "未評価"}
    >
      {steps.map((step) =>
        onChange ? (
          <Pressable
            key={step}
            onPress={() => onChange(allowClear && step === value ? 0 : step)}
            style={styles.target}
            accessibilityRole="button"
            accessibilityLabel={`5段階の${step}`}
            accessibilityState={{ selected: step === value }}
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
  // 隣の数を押し間違えない大きさ (VIEW08)。
  target: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
