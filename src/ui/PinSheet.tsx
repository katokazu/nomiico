import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { parseLocalDate, toLocalDate } from "@/domain/calendar";
import type { Restaurant } from "@/domain/models";
import {
  NORMAL_PIN_ID,
  PIN_RELEASE_KINDS,
  PIN_RELEASE_LABELS,
  resolvePinRelease,
  type PinChange,
  type PinRelease,
  type PinReleaseKind,
  type PinType,
} from "@/domain/pins";
import { refreshPinQueries, usePinSheetStore, usePinTypes, useQuickPin } from "@/state/pins";
import { useSetPreference } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { BottomSheet } from "@/ui/BottomSheet";
import { Button } from "@/ui/Button";
import { DatePickerField } from "@/ui/DatePickerField";
import { formatDate, formatTime } from "@/ui/dateLabels";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { PinTypeEditor, type PinTypeDraft } from "@/ui/PinTypeEditor";
import { colors, radii, themedStyles } from "@/ui/theme";

/** 1つの店のピンをまとめて選ぶシート (PIN02・PIN04)。画面のどこから開いても同じものを使う。 */
export function PinSheet() {
  const { restaurantId, close } = usePinSheetStore();
  const types = usePinTypes();
  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: restaurantId !== null,
  });
  if (!restaurantId || !restaurant || !types) return null;
  return <PinSheetBody key={restaurantId} restaurant={restaurant} types={types} onClose={close} />;
}

interface PinState {
  pinned: boolean;
  release: PinRelease;
}

function currentState(restaurant: Restaurant, pinId: string): PinState {
  if (pinId === NORMAL_PIN_ID) {
    return {
      pinned: !!restaurant.pinnedAt,
      release: restaurant.pinRelease ?? { kind: "manual" },
    };
  }
  const pin = restaurant.pins?.find(({ type }) => type.id === pinId);
  return { pinned: !!pin, release: pin?.release ?? { kind: "manual" } };
}

function PinSheetBody({
  restaurant,
  types,
  onClose,
}: {
  restaurant: Restaurant;
  types: PinType[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const setPreference = useSetPreference();
  const quickPin = useQuickPin();
  const [edits, setEdits] = useState<Record<string, PinState>>({});
  // 最後に付けた種類を、次の短押しで使う。
  const [quickId, setQuickId] = useState(quickPin.id);
  const [adding, setAdding] = useState(false);
  const stateOf = (pinId: string) => edits[pinId] ?? currentState(restaurant, pinId);
  const edit = (pinId: string, state: PinState) =>
    setEdits((current) => ({ ...current, [pinId]: state }));

  const save = useSingleMutation<void, void>({
    mutationFn: async () => {
      const changes = Object.entries(edits).flatMap(([pinId, next]): PinChange[] => {
        const before = currentState(restaurant, pinId);
        if (!next.pinned) return before.pinned ? [{ pinId, pinned: false }] : [];
        const same =
          before.pinned &&
          before.release.kind === next.release.kind &&
          before.release.expiresAt === next.release.expiresAt;
        return same ? [] : [{ pinId, pinned: true, release: next.release }];
      });
      await localSqliteRepository.transaction(() =>
        localSqliteRepository.pins.setPins(restaurant.id, changes),
      );
      await setPreference("quickPinId", quickId === NORMAL_PIN_ID ? undefined : quickId);
    },
    onSuccess: () => {
      refreshPinQueries(queryClient);
      onClose();
    },
    onError: () =>
      Alert.alert("ピンを変更できませんでした", "ピンは変わっていません。もう一度お試しください。"),
  });
  const create = useSingleMutation<PinType, PinTypeDraft>({
    mutationFn: (draft) => localSqliteRepository.pins.createType(draft),
    onSuccess: async (type) => {
      await queryClient.invalidateQueries({ queryKey: ["pinTypes"] });
      edit(type.id, { pinned: true, release: { kind: "manual" } });
      setQuickId(type.id);
      setAdding(false);
    },
    onError: () => Alert.alert("追加できませんでした", "同じ名前のピンがないか確認してください。"),
  });

  const quickType = types.find((type) => type.id === quickId);
  return (
    <BottomSheet visible title={`ピン・${restaurant.name}`} onClose={onClose}>
      {[undefined, ...types].map((type) => {
        const pinId = type?.id ?? NORMAL_PIN_ID;
        const state = stateOf(pinId);
        return (
          <PinRow
            key={pinId}
            type={type}
            state={state}
            onToggle={() => {
              edit(pinId, { pinned: !state.pinned, release: { kind: "manual" } });
              if (!state.pinned) setQuickId(pinId);
            }}
            onChangeRelease={(release) => edit(pinId, { pinned: true, release })}
          />
        );
      })}
      <Text style={styles.quick}>
        次に一覧のピンを短く押すと「{quickType?.name ?? "通常ピン"}」を付け外しします。
      </Text>
      {adding ? (
        <PinTypeEditor
          busy={create.isPending}
          onSubmit={(draft) => create.mutate(draft)}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <>
          <View style={styles.links}>
            <Link icon="add" label="ピンを追加" onPress={() => setAdding(true)} />
            <Link
              icon="settings-outline"
              label="ピンを管理"
              onPress={() => {
                onClose();
                router.push("/pins" as never);
              }}
            />
          </View>
          <Button label="保存" onPress={() => save.mutate()} disabled={save.isPending} />
        </>
      )}
    </BottomSheet>
  );
}

function PinRow({
  type,
  state,
  onToggle,
  onChangeRelease,
}: {
  type?: PinType;
  state: PinState;
  onToggle: () => void;
  onChangeRelease: (release: PinRelease) => void;
}) {
  const [picking, setPicking] = useState(false);
  const { kind, expiresAt } = state.release;
  // 「日付を指定」はその日いっぱい残すので、外れる時刻の前日を選択日として見せる。
  const pickedDate = expiresAt ? new Date(Date.parse(expiresAt) - 1) : new Date();
  const choose = (next: PinReleaseKind) => {
    onChangeRelease(resolvePinRelease(next, new Date(), next === "date" ? pickedDate : undefined));
    if (next !== "date") setPicking(false);
  };
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.rowMain}
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: state.pinned }}
      >
        <Ionicons
          name={state.pinned ? "checkbox" : "square-outline"}
          size={24}
          color={state.pinned ? colors.primary : colors.faint}
        />
        <Ionicons name={pinIcon(type)} size={19} color={pinColor(type?.color)} />
        <Text style={styles.name}>{type?.name ?? "通常ピン"}</Text>
      </Pressable>
      {state.pinned && (
        <Pressable
          style={styles.release}
          onPress={() => setPicking(!picking)}
          accessibilityRole="button"
          accessibilityState={{ expanded: picking }}
        >
          <Text style={styles.releaseLabel}>{describeRelease(state.release)}</Text>
          <Ionicons name={picking ? "chevron-up" : "chevron-down"} size={16} color={colors.sub} />
        </Pressable>
      )}
      {state.pinned && picking && (
        <View style={styles.kinds} accessibilityRole="radiogroup">
          {PIN_RELEASE_KINDS.map((option) => (
            <Pressable
              key={option}
              style={[styles.kind, option === kind && styles.kindOn]}
              onPress={() => choose(option)}
              accessibilityRole="radio"
              accessibilityState={{ checked: option === kind }}
            >
              <Text style={[styles.kindLabel, option === kind && styles.kindLabelOn]}>
                {PIN_RELEASE_LABELS[option]}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {state.pinned && picking && kind === "date" && (
        <DatePickerField
          value={toLocalDate(pickedDate)}
          minDate={toLocalDate(new Date())}
          onChange={(value) =>
            onChangeRelease(
              resolvePinRelease("date", new Date(), parseLocalDate(value) ?? undefined),
            )
          }
        />
      )}
    </View>
  );
}

/** 外れる日時を具体的に示す。日付指定は「その日いっぱい」と書く。 */
export function describeRelease({ kind, expiresAt }: PinRelease): string {
  if (kind === "visit") return "訪問を記録すると外れます";
  if (!expiresAt) return "自分で外すまで残します";
  const at = new Date(expiresAt);
  const midnight = at.getHours() === 0 && at.getMinutes() === 0;
  const shown = midnight ? new Date(at.getTime() - 1) : at;
  const day = formatDate(shown.toISOString());
  return midnight
    ? `${day} いっぱいで外れます`
    : `${day} ${formatTime(at)} に外れます`;
}

function Link({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.link} onPress={onPress} accessibilityRole="button">
      <Ionicons name={icon} size={17} color={colors.primaryDark} />
      <Text style={styles.linkLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    row: { gap: 6 },
    rowMain: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
    name: { flex: 1, fontSize: 15, fontWeight: "600", color: c.ink },
    release: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 40,
      marginLeft: 34,
    },
    releaseLabel: { flexShrink: 1, fontSize: 13, color: c.sub },
    kinds: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginLeft: 34 },
    kind: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
    },
    kindOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    kindLabel: { fontSize: 13, fontWeight: "600", color: c.body },
    kindLabelOn: { color: c.primaryDark },
    quick: {
      fontSize: 13,
      lineHeight: 19,
      color: c.sub,
      backgroundColor: c.surfaceAlt,
      borderRadius: radii.sm,
      padding: 10,
    },
    links: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    link: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 44 },
    linkLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
