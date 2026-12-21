import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { RatingRangeCriteria } from "@/domain/models";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 評価レンジ(行きたい度/お気に入り度/個人的評価の下限・上限)の選択UI。
 * 決定モードの条件フォームと探すタブの詳細検索で共有する。
 * 変更は該当指標のmin/maxキーだけを含むpatchで通知する(下限0/上限5はundefined)。
 */
export function RatingRangeFields({
  value,
  onChange,
}: {
  value: RatingRangeCriteria;
  onChange: (patch: RatingRangeCriteria) => void;
}) {
  return (
    <View style={styles.ratingRanges}>
      <Text style={styles.ratingHint}>左端の薄いアイコンが0です。下限0・上限5は指定なしです。</Text>
      {RATING_RANGE_METRICS.map((metric) => (
        <RatingRangeRow
          key={metric.minKey}
          metric={metric}
          min={value[metric.minKey]}
          max={value[metric.maxKey]}
          onChange={(min, max) => onChange({ [metric.minKey]: min, [metric.maxKey]: max })}
        />
      ))}
    </View>
  );
}

/** 評価レンジ条件の対象。RatingRangeCriteriaのmin/maxキーと表示シンボルの対応。 */
const RATING_RANGE_METRICS = [
  {
    label: "行きたい度",
    icon: "walk" as const,
    offIcon: "walk-outline" as const,
    color: colors.walk,
    minKey: "desireLevelMin" as const,
    maxKey: "desireLevelMax" as const,
  },
  {
    label: "お気に入り度",
    icon: "heart" as const,
    offIcon: "heart-outline" as const,
    color: colors.heart,
    minKey: "favoriteLevelMin" as const,
    maxKey: "favoriteLevelMax" as const,
  },
  {
    label: "個人的評価",
    icon: "star" as const,
    offIcon: "star-outline" as const,
    color: colors.star,
    minKey: "personalRatingMin" as const,
    maxKey: "personalRatingMax" as const,
  },
];

const RATING_STEPS = [1, 2, 3, 4, 5];

/**
 * 1指標分の評価レンジ選択。下限0/上限5は「指定なし」としてundefinedに落とす。
 * 下限>上限にならないよう、交差する選択はもう一方を同じ値へ引き寄せる。
 */
function RatingRangeRow({
  metric,
  min,
  max,
  onChange,
}: {
  metric: (typeof RATING_RANGE_METRICS)[number];
  min: number | undefined;
  max: number | undefined;
  onChange: (min: number | undefined, max: number | undefined) => void;
}) {
  const effectiveMin = min ?? 0;
  const effectiveMax = max ?? 5;

  const pickMin = (value: number) => {
    const nextMax = value > effectiveMax ? value : effectiveMax;
    onChange(value === 0 ? undefined : value, nextMax === 5 ? undefined : nextMax);
  };
  const pickMax = (value: number) => {
    const nextMin = value < effectiveMin ? value : effectiveMin;
    onChange(nextMin === 0 ? undefined : nextMin, value === 5 ? undefined : value);
  };

  return (
    <View style={styles.ratingRow}>
      <View style={styles.ratingLabelRow}>
        <Ionicons name={metric.icon} size={15} color={metric.color} />
        <Text style={styles.ratingLabel}>{metric.label}</Text>
        {(min !== undefined || max !== undefined) && (
          <Text style={styles.ratingSummary}>
            {effectiveMin}〜{effectiveMax}
          </Text>
        )}
      </View>
      <RatingBoundPicker label="下限" metric={metric} selected={effectiveMin} onPick={pickMin} />
      <RatingBoundPicker label="上限" metric={metric} selected={effectiveMax} onPick={pickMax} />
    </View>
  );
}

function RatingBoundPicker({
  label,
  metric,
  selected,
  onPick,
}: {
  label: string;
  metric: (typeof RATING_RANGE_METRICS)[number];
  selected: number;
  onPick: (value: number) => void;
}) {
  return (
    <View style={styles.ratingBoundRow}>
      <Text style={styles.ratingBoundLabel}>{label}</Text>
      <Pressable
        onPress={() => onPick(0)}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`${metric.label}${label}を0にする`}
        style={[styles.ratingZeroButton, selected === 0 && styles.ratingZeroButtonSelected]}
      >
        <Ionicons
          name={metric.offIcon}
          size={18}
          color={selected === 0 ? metric.color : colors.ratingOff}
        />
      </Pressable>
      <View style={styles.ratingMeter}>
        {RATING_STEPS.map((step) => (
          <Pressable
            key={step}
            onPress={() => onPick(step)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${metric.label}${label}を${step}にする`}
            style={styles.ratingIconButton}
          >
            <Ionicons
              name={step <= selected ? metric.icon : metric.offIcon}
              size={20}
              color={step <= selected ? metric.color : colors.ratingOff}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    ratingRanges: { width: "100%", gap: 14 },
    ratingHint: { fontSize: 12, color: c.faint },
    ratingRow: { gap: 6 },
    ratingLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    ratingLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    ratingSummary: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    ratingBoundRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    ratingBoundLabel: { width: 32, fontSize: 12, fontWeight: "600", color: c.sub },
    ratingZeroButton: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    ratingZeroButtonSelected: {
      borderColor: c.primaryBorder,
      backgroundColor: c.primarySoft,
    },
    ratingMeter: { flexDirection: "row", alignItems: "center", gap: 2 },
    ratingIconButton: {
      width: 28,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
    },
  }),
);
