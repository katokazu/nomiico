import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { PinType } from "@/domain/pins";
import { pinTypesQuery, refreshPinQueries } from "@/state/pins";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { LoadError } from "@/ui/LoadError";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { PinTypeEditor, type PinTypeDraft } from "@/ui/PinTypeEditor";
import { cardSurface, colors, radii, themedStyles } from "@/ui/theme";

/** ピンの種類の管理 (docs/specs/follow-up/pins-and-personalization.md PIN01)。 */
export default function PinsScreen() {
  const queryClient = useQueryClient();
  const { data: types, isError, refetch } = useQuery(pinTypesQuery);
  const [editing, setEditing] = useState<string | "new" | null>(null);

  const refresh = () => refreshPinQueries(queryClient);
  const save = useSingleMutation<unknown, { id?: string; draft: PinTypeDraft }>({
    mutationFn: ({ id, draft }) =>
      id
        ? localSqliteRepository.pins.updateType(id, draft)
        : localSqliteRepository.pins.createType(draft),
    onSuccess: () => {
      refresh();
      setEditing(null);
    },
    onError: () => Alert.alert("保存できませんでした", "同じ名前のピンがないか確認してください。"),
  });
  const reorder = useSingleMutation<void, string[]>({
    mutationFn: (ids) =>
      localSqliteRepository.transaction(() => localSqliteRepository.pins.reorderTypes(ids)),
    onSuccess: refresh,
  });
  const remove = useSingleMutation<void, string>({
    mutationFn: (id) => localSqliteRepository.pins.deleteType(id),
    onSuccess: refresh,
    onError: () => Alert.alert("削除できませんでした", "もう一度お試しください。"),
  });

  const confirmRemove = async (type: PinType) => {
    const [count, usages] = await Promise.all([
      localSqliteRepository.pins.countUsage(type.id),
      localSqliteRepository.conditions.listUsages("pin", type.id),
    ]);
    const lines = [
      count > 0
        ? `${count}店からこのピンだけが外れます。お店・通常ピン・ほかのピンは残ります。`
        : "このピンが付いたお店はありません。",
    ];
    if (usages.length > 0) {
      const names = usages.map(({ name }) => `「${name}」`).join("、");
      lines.push(`${names}で使っています。削除すると、この条件に合うお店はなくなります。`);
    }
    Alert.alert(`「${type.name}」を削除しますか？`, lines.join("\n\n"), [
      { text: "キャンセル", style: "cancel" },
      { text: "削除", style: "destructive", onPress: () => remove.mutate(type.id) },
    ]);
  };

  if (isError && !types) return <LoadError onRetry={() => void refetch()} />;

  const move = (index: number, by: -1 | 1) => {
    const ids = types!.map((type) => type.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    reorder.mutate(ids);
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Text style={styles.lead}>
        色ごとの意味は自由に決められます。1つのお店に何種類でも付けられ、いつものピン留めはそのまま使えます。
      </Text>
      {types?.map((type, index) =>
        editing === type.id ? (
          <PinTypeEditor
            key={type.id}
            initial={type}
            busy={save.isPending}
            onSubmit={(draft) => save.mutate({ id: type.id, draft })}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <View key={type.id} style={styles.card}>
            <Pressable
              style={styles.main}
              onPress={() => setEditing(type.id)}
              accessibilityRole="button"
              accessibilityLabel={`${type.name}を編集`}
            >
              <Ionicons name={pinIcon(type)} size={20} color={pinColor(type.color)} />
              <Text style={styles.name}>{type.name}</Text>
            </Pressable>
            <IconButton
              icon="arrow-up"
              label={`${type.name}を上へ`}
              disabled={index === 0 || reorder.isPending}
              onPress={() => move(index, -1)}
            />
            <IconButton
              icon="arrow-down"
              label={`${type.name}を下へ`}
              disabled={index === types.length - 1 || reorder.isPending}
              onPress={() => move(index, 1)}
            />
            <View style={styles.gap} />
            <IconButton
              icon="trash-outline"
              label={`${type.name}を削除`}
              disabled={remove.isPending}
              onPress={() => void confirmRemove(type)}
            />
          </View>
        ),
      )}
      {editing === "new" ? (
        <PinTypeEditor
          busy={save.isPending}
          onSubmit={(draft) => save.mutate({ draft })}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <Button label="ピンを追加" icon="add" onPress={() => setEditing("new")} />
      )}
    </ScrollView>
  );
}

function IconButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.icon, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Ionicons name={icon} size={20} color={colors.body} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    body: { padding: 16, gap: 12 },
    lead: { fontSize: 13, lineHeight: 20, color: c.sub },
    card: {
      ...cardSurface(c),
      borderRadius: radii.md,
      flexDirection: "row",
      alignItems: "center",
      paddingLeft: 14,
    },
    main: { flex: 1, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10 },
    name: { flex: 1, fontSize: 15, fontWeight: "600", color: c.ink },
    icon: { width: 44, height: 48, alignItems: "center", justifyContent: "center" },
    gap: { width: 8 },
    disabled: { opacity: 0.3 },
  }),
);
