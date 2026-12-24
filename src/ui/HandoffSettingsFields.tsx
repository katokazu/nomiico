import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import {
  HANDOFF_FIELD_LABELS,
  HANDOFF_FIELDS,
  maskForHandoff,
  type HandoffSettings,
} from "@/domain/handoff";
import type { CandidateFilter } from "@/domain/models";
import { HandoffRow } from "@/ui/HandoffRow";
import { colors, themedStyles } from "@/ui/theme";

/** スマホを渡す前に、本人が見せる内容を決めるところ (PLUS04)。見本は実際の候補で見せる。 */
export function HandoffSettingsFields({
  value,
  filter,
  onChange,
}: {
  value: HandoffSettings;
  filter: CandidateFilter;
  onChange: (value: HandoffSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const { data: sample } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "handoffSample"],
    queryFn: async () =>
      (
        await localSqliteRepository.restaurants.pickCandidates(filter, {
          limit: 1,
          orderBy: "decisionPrefilter",
        })
      )[0] ?? null,
    enabled: value.enabled && open,
  });
  const track = { false: colors.border, true: colors.primary };
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={styles.title}>手渡し中は個人的な情報を隠す</Text>
          <Text style={styles.note}>
            {value.enabled
              ? "店名・ジャンル・エリア・予算だけを見せます。終わったら、持ち主に戻してから結果を開きます。"
              : "写真・評価・訪問済みなども見えます。ほかの画面にも移動できます。"}
          </Text>
        </View>
        <Switch
          value={value.enabled}
          onValueChange={(enabled) => onChange({ ...value, enabled })}
          trackColor={track}
          thumbColor={colors.surface}
          accessibilityLabel="手渡し中は個人的な情報を隠す"
        />
      </View>
      {value.enabled && (
        <Pressable
          onPress={() => setOpen((current) => !current)}
          style={styles.toggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
        >
          <Text style={styles.toggleText}>
            {open
              ? "見せる項目を閉じる"
              : value.show.length > 0
                ? `見せる項目を選ぶ（追加 ${value.show.length}）`
                : "見せる項目を選ぶ"}
          </Text>
        </Pressable>
      )}
      {value.enabled && open && (
        <>
          {HANDOFF_FIELDS.map((field) => {
            const on = value.show.includes(field);
            return (
              <View key={field} style={styles.row}>
                <Text style={[styles.field, styles.text]}>{HANDOFF_FIELD_LABELS[field]}</Text>
                <Switch
                  value={on}
                  onValueChange={() =>
                    onChange({
                      ...value,
                      show: on
                        ? value.show.filter((item) => item !== field)
                        : HANDOFF_FIELDS.filter(
                            (item) => item === field || value.show.includes(item),
                          ),
                    })
                  }
                  trackColor={track}
                  thumbColor={colors.surface}
                  accessibilityLabel={`${HANDOFF_FIELD_LABELS[field]}を見せる`}
                />
              </View>
            );
          })}
          {sample && (
            <>
              <Text style={styles.note}>
                見え方の見本（写真やメモは、右の矢印を押すと開きます）
              </Text>
              <HandoffRow restaurant={maskForHandoff(sample, value.show)} />
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    root: { gap: 8 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
    text: { flex: 1, gap: 2 },
    title: { fontSize: 15, fontWeight: "700", color: c.ink },
    field: { fontSize: 14, color: c.body },
    note: { fontSize: 12, lineHeight: 18, color: c.sub },
    toggle: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
    toggleText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
