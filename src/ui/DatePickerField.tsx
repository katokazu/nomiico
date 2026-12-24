import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { buildMonthGrid, parseLocalDate, toLocalDate, WEEKDAY_LABELS } from "@/domain/calendar";
import { Modal } from "@/ui/AppModal";
import { colors, themedStyles } from "@/ui/theme";

/**
 * ローカル日付(YYYY-MM-DD)のカレンダー入力。タップでモーダルの月カレンダーを開き、
 * 日付タップで確定する。ネイティブモジュールに依存しない自前実装
 * (docs/adr: 無料運用・依存最小の方針)。
 */

interface DatePickerFieldProps {
  value: string; // YYYY-MM-DD
  onChange: (value: string) => void;
  minDate?: string; // これより前の日は選択不可(YYYY-MM-DD)
  maxDate?: string; // これより後の日は選択不可(YYYY-MM-DD)。訪問記録は未来日を防ぐ
}

export function DatePickerField({ value, onChange, minDate, maxDate }: DatePickerFieldProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable style={styles.field} onPress={() => setOpen(true)}>
        <Ionicons name="calendar-outline" size={18} color={colors.sub} />
        <Text style={styles.fieldLabel}>{displayLabel(value)}</Text>
        <Ionicons name="chevron-down" size={16} color={colors.faint} />
      </Pressable>
      {open && (
        <CalendarModal
          value={value}
          minDate={minDate}
          maxDate={maxDate}
          onClose={() => setOpen(false)}
          onSelect={(selected) => {
            onChange(selected);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function CalendarModal({
  value,
  minDate,
  maxDate,
  onClose,
  onSelect,
}: {
  value: string;
  minDate?: string;
  maxDate?: string;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const initial = parseLocalDate(value) ?? new Date();
  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth()); // 0-11

  const today = toLocalDate(new Date());
  const weeks = buildMonthGrid(year, month);

  const movePrev = () => {
    if (month === 0) {
      setYear(year - 1);
      setMonth(11);
    } else {
      setMonth(month - 1);
    }
  };
  const moveNext = () => {
    if (month === 11) {
      setYear(year + 1);
      setMonth(0);
    } else {
      setMonth(month + 1);
    }
  };
  // 月内すべてが選択不可になる先の月へは進めない。
  const nextDisabled = !!maxDate && firstOfMonthIso(year, month, +1) > maxDate;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* カレンダー本体のタップで背面Pressableが反応しないよう素通りさせない。 */}
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <View style={styles.monthHeader}>
            <Pressable onPress={movePrev} hitSlop={10} style={styles.monthArrow}>
              <Ionicons name="chevron-back" size={20} color={colors.body} />
            </Pressable>
            <Text style={styles.monthLabel}>
              {year}年{month + 1}月
            </Text>
            <Pressable
              onPress={moveNext}
              hitSlop={10}
              style={[styles.monthArrow, nextDisabled && styles.monthArrowDisabled]}
              disabled={nextDisabled}
            >
              <Ionicons name="chevron-forward" size={20} color={colors.body} />
            </Pressable>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAY_LABELS.map((label) => (
              <Text key={label} style={styles.weekday}>
                {label}
              </Text>
            ))}
          </View>

          {weeks.map((week, weekIndex) => (
            <View key={weekIndex} style={styles.weekRow}>
              {week.map((day, dayIndex) => {
                if (day === null) {
                  return <View key={dayIndex} style={styles.dayCell} />;
                }
                const iso = toLocalDate(new Date(year, month, day));
                const disabled = (!!maxDate && iso > maxDate) || (!!minDate && iso < minDate);
                const selected = iso === value;
                const isToday = iso === today;
                return (
                  <Pressable
                    key={dayIndex}
                    style={[
                      styles.dayCell,
                      isToday && styles.dayCellToday,
                      selected && styles.dayCellSelected,
                    ]}
                    disabled={disabled}
                    onPress={() => onSelect(iso)}
                  >
                    <Text
                      style={[
                        styles.dayLabel,
                        disabled && styles.dayLabelDisabled,
                        selected && styles.dayLabelSelected,
                      ]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}

          <Pressable style={styles.todayButton} onPress={() => onSelect(today)}>
            <Text style={styles.todayButtonLabel}>今日にする</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function firstOfMonthIso(year: number, month: number, offsetMonths: number): string {
  return toLocalDate(new Date(year, month + offsetMonths, 1));
}

function displayLabel(value: string): string {
  const date = parseLocalDate(value);
  if (!date) {
    return value;
  }
  const weekday = WEEKDAY_LABELS[date.getDay()];
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 (${weekday})`;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    field: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      backgroundColor: c.surface,
    },
    fieldLabel: { flex: 1, fontSize: 15, color: c.ink },
    backdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.35)",
      justifyContent: "center",
      padding: 24,
    },
    sheet: {
      backgroundColor: c.surface,
      borderRadius: 16,
      padding: 16,
      gap: 4,
    },
    monthHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 8,
    },
    monthArrow: { padding: 4 },
    monthArrowDisabled: { opacity: 0.3 },
    monthLabel: { fontSize: 16, fontWeight: "800", color: c.ink },
    weekRow: { flexDirection: "row" },
    weekday: {
      flex: 1,
      textAlign: "center",
      fontSize: 12,
      color: c.faint,
      fontWeight: "700",
      paddingVertical: 4,
    },
    dayCell: {
      flex: 1,
      aspectRatio: 1,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 999,
    },
    dayCellToday: { borderWidth: 1, borderColor: c.primaryBorder },
    dayCellSelected: { backgroundColor: c.primary },
    dayLabel: { fontSize: 14, color: c.ink },
    dayLabelDisabled: { color: c.ratingOff },
    dayLabelSelected: { color: c.onPrimary, fontWeight: "700" },
    todayButton: { alignSelf: "center", minHeight: 48, justifyContent: "center", paddingHorizontal: 16 },
    todayButtonLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
