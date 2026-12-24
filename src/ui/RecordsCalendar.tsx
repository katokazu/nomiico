import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { buildMonthGrid, monthRange, toLocalDate, WEEKDAY_LABELS } from "@/domain/calendar";
import { withRestaurants } from "@/state/visitTimeline";
import { LoadError } from "@/ui/LoadError";
import { TimelineVisitCard } from "@/ui/TimelineVisitCard";
import { colors, themedStyles } from "@/ui/theme";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";

/** 記録タブのカレンダー表示 (docs/specs/choice-and-visit.md V8)。日を選ぶと、その日の記録をすべて出す。 */
export function RecordsCalendar() {
  const today = new Date();
  const [{ year, month }, setMonth] = useState({
    year: today.getFullYear(),
    month: today.getMonth(),
  });
  const [selected, setSelected] = useState(toLocalDate(today));

  const scrollRef = useRef<ScrollView>(null);
  useScrollToTopOnTabPress((animated) => scrollRef.current?.scrollTo({ y: 0, animated }));

  const { data, isError, refetch } = useQuery({
    queryKey: ["visits", "month", year, month],
    queryFn: async () => {
      const { from, to } = monthRange(year, month);
      return withRestaurants(await localSqliteRepository.visits.listBetween(from, to));
    },
  });
  const byDay = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>>();
    for (const item of data ?? []) {
      const day = toLocalDate(new Date(item.visit.visitedAt));
      map.set(day, [...(map.get(day) ?? []), item]);
    }
    return map;
  }, [data]);

  const move = (offset: number) => {
    const next = new Date(year, month + offset, 1);
    setMonth({ year: next.getFullYear(), month: next.getMonth() });
    setSelected(toLocalDate(next));
  };
  const isLatest = year === today.getFullYear() && month === today.getMonth();
  const items = byDay.get(selected) ?? [];
  const [, selectedMonth, selectedDay] = selected.split("-").map(Number);

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={styles.container}>
      <View style={styles.monthRow}>
        <Pressable
          onPress={() => move(-1)}
          hitSlop={12}
          style={styles.arrow}
          accessibilityRole="button"
          accessibilityLabel="前の月"
        >
          <Ionicons name="chevron-back" size={20} color={colors.body} />
        </Pressable>
        <Text style={styles.month}>
          {year}年{month + 1}月
        </Text>
        <Pressable
          onPress={() => move(1)}
          hitSlop={12}
          style={[styles.arrow, isLatest && styles.disabled]}
          disabled={isLatest}
          accessibilityRole="button"
          accessibilityLabel="次の月"
        >
          <Ionicons name="chevron-forward" size={20} color={colors.body} />
        </Pressable>
      </View>

      <View>
        <View style={styles.week}>
          {WEEKDAY_LABELS.map((label) => (
            <Text key={label} style={styles.weekday}>
              {label}
            </Text>
          ))}
        </View>
        {buildMonthGrid(year, month).map((week, weekIndex) => (
          <View key={weekIndex} style={styles.week}>
            {week.map((day, dayIndex) => {
              if (day === null) return <View key={dayIndex} style={styles.day} />;
              const date = toLocalDate(new Date(year, month, day));
              const count = byDay.get(date)?.length ?? 0;
              const isSelected = date === selected;
              return (
                <Pressable
                  key={dayIndex}
                  style={[styles.day, isSelected && styles.daySelected]}
                  onPress={() => setSelected(date)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${month + 1}月${day}日、記録${count}件`}
                >
                  <Text style={[styles.dayLabel, isSelected && styles.dayLabelSelected]}>
                    {day}
                  </Text>
                  <Text style={[styles.dayCount, isSelected && styles.dayLabelSelected]}>
                    {count > 0 ? (count > 1 ? `●${count}` : "●") : ""}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {isError ? (
        <LoadError onRetry={() => void refetch()} />
      ) : (
        <>
          <Text style={styles.heading}>
            {selectedMonth}月{selectedDay}日の記録
          </Text>
          {data && items.length === 0 && <Text style={styles.empty}>この日の記録はありません。</Text>}
          {items.map(({ visit, restaurant }) => (
            <TimelineVisitCard key={visit.id} visit={visit} restaurant={restaurant} />
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 12, paddingVertical: 14 },
    monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    arrow: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    disabled: { opacity: 0.3 },
    month: { fontSize: 17, fontWeight: "800", color: c.ink },
    week: { flexDirection: "row" },
    weekday: { flex: 1, textAlign: "center", fontSize: 12, color: c.sub, paddingVertical: 4 },
    day: {
      flex: 1,
      minHeight: 46,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
    },
    daySelected: { backgroundColor: c.primary },
    dayLabel: { fontSize: 15, color: c.ink },
    dayLabelSelected: { color: c.onPrimary, fontWeight: "700" },
    dayCount: { fontSize: 10, color: c.primary, lineHeight: 13 },
    heading: { fontSize: 14, fontWeight: "800", color: c.body, marginTop: 4 },
    empty: { fontSize: 14, color: c.sub },
  }),
);
