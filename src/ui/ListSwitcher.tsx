import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import type { RestaurantList } from "@/domain/models";
import { smartListNeedsFix } from "@/domain/smartList";
import { showProUpsell } from "@/services/entitlement/upsell";
import { switchActiveList } from "@/services/lists/activeList";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { Modal } from "@/ui/AppModal";
import { Button } from "@/ui/Button";
import { DEFAULT_TAG_COLOR, isTagIconName } from "@/ui/tagIcons";
import { colors, themedStyles } from "@/ui/theme";
import { useListContext } from "@/ui/useListContext";

/** 条件で集まるリストは、アイコンを決めていなければ漏斗で見分けられるようにする。 */
export function listIcon(list: RestaurantList): React.ComponentProps<typeof Ionicons>["name"] {
  if (isTagIconName(list.icon)) return list.icon;
  return list.smart ? "funnel-outline" : "albums-outline";
}

/**
 * 主要タブ(ホーム・保存・探す)のヘッダーに置く、いまのリストのチップ (docs/specs/lists.md #切り替え)。
 * 「すべて」以外を選んでいる間はアクセント色にして、「店が消えた」と誤解させない。
 * タップでリスト選択シートを開く。
 */
export function ListSwitcherChip() {
  const { activeList } = useListContext();
  const [open, setOpen] = useState(false);
  const scoped = activeList !== null;
  return (
    <>
      <Pressable
        hitSlop={10}
        onPress={() => setOpen(true)}
        style={[styles.chip, scoped && styles.chipScoped]}
        accessibilityRole="button"
        accessibilityLabel={`いまのリスト: ${activeList?.name ?? "すべて"}。タップで切り替え`}
      >
        <Ionicons
          name={scoped ? "albums" : "albums-outline"}
          size={14}
          color={scoped ? colors.onPrimary : colors.sub}
        />
        <Text style={[styles.chipLabel, scoped && styles.chipLabelScoped]} numberOfLines={1}>
          {activeList?.name ?? "すべて"}
        </Text>
        <Ionicons name="chevron-down" size={12} color={scoped ? colors.onPrimary : colors.faint} />
      </Pressable>
      <ListSwitcherSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

function ListSwitcherSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { lists, activeList, isPro } = useListContext();
  const lookups = useCriteriaLookups();
  const activeId = activeList?.id ?? null;

  const switchMutation = useMutation({
    mutationFn: (listId: string | null) => switchActiveList(queryClient, listId),
    onSuccess: onClose,
    onError: () =>
      Alert.alert("切り替えられませんでした", "しばらくしてからもう一度お試しください。"),
  });

  const openOrganize = () => {
    onClose();
    router.push("/lists");
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* シート内のタップで閉じないよう、内側は Pressable で受け止める。 */}
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>リストを切り替える</Text>
          <Text style={styles.lead}>
            選んだリストの店だけが、今日の一店・決定モード・保存・探す・通知に出ます。
          </Text>

          {!isPro && lists.length === 0 ? (
            <View style={styles.intro}>
              <Text style={styles.introText}>
                「京都旅行」「会社近く」のようにリストを作っておくと、切り替えるだけでその場所の店から決められます。
              </Text>
              <Button
                label="Pro でリストを使う"
                icon="sparkles-outline"
                onPress={() => {
                  onClose();
                  showProUpsell("lists");
                }}
              />
              <Button
                label="条件で集まるスマートリストを作る"
                icon="funnel-outline"
                variant="secondary"
                onPress={openOrganize}
              />
            </View>
          ) : (
            <ScrollView style={styles.rows} contentContainerStyle={styles.rowsContent}>
              <SheetRow
                label="すべて"
                icon="apps-outline"
                selected={activeId === null}
                onPress={() => switchMutation.mutate(null)}
              />
              {lists.map((list) => (
                <SheetRow
                  key={list.id}
                  label={list.name}
                  icon={listIcon(list)}
                  color={list.color ?? DEFAULT_TAG_COLOR}
                  count={list.restaurantCount}
                  needsFix={!!list.smart && smartListNeedsFix(list.smart, lookups)}
                  selected={activeId === list.id}
                  onPress={() => switchMutation.mutate(list.id)}
                />
              ))}
            </ScrollView>
          )}

          {(isPro || lists.length > 0) && (
            <Pressable style={styles.manage} onPress={openOrganize}>
              <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
              <Text style={styles.manageLabel}>リストを作る・整理する</Text>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SheetRow({
  label,
  icon,
  color = colors.sub,
  count,
  needsFix,
  selected,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color?: string;
  count?: number;
  /** 削除したラベルなどが条件に残り、0件で止まっているスマートリスト。 */
  needsFix?: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        selected && styles.rowSelected,
        pressed && styles.rowPressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.rowLabel, selected && styles.rowLabelSelected]} numberOfLines={1}>
        {label}
      </Text>
      {needsFix && <Text style={styles.rowFix}>要修正</Text>}
      {count !== undefined && <Text style={styles.rowCount}>{count}店</Text>}
      {selected && <Ionicons name="checkmark" size={18} color={colors.primary} />}
    </Pressable>
  );
}

/**
 * 店を入れる先のリストを 1 つ選ぶシート(探すタブのまとめて追加で使う)。
 */
export function ListPickerSheet({
  visible,
  title,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  onPick: (listId: string) => void;
  onClose: () => void;
}) {
  const { fixedLists: lists } = useListContext();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Text style={styles.title}>{title}</Text>
          {lists.length === 0 ? (
            <View style={styles.intro}>
              <Text style={styles.introText}>
                まだリストがありません。先にリストを作ってください。
              </Text>
              <Button
                label="リストを作る"
                icon="add-circle-outline"
                onPress={() => {
                  onClose();
                  router.push("/lists");
                }}
              />
            </View>
          ) : (
            <ScrollView style={styles.rows} contentContainerStyle={styles.rowsContent}>
              {lists.map((list) => (
                <SheetRow
                  key={list.id}
                  label={list.name}
                  icon={listIcon(list)}
                  color={list.color ?? DEFAULT_TAG_COLOR}
                  count={list.restaurantCount}
                  selected={false}
                  onPress={() => onPick(list.id)}
                />
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * リストのせいで一覧・候補が空になったときの案内 (docs/specs/lists.md #エッジケース)。
 * 「すべて」のときは何も出さない(呼び出し側の通常の空状態に任せる)。
 */
export function ActiveListEmptyNotice({
  message,
  buttonLabel = "「すべて」に戻す",
}: {
  message?: string;
  buttonLabel?: string;
}) {
  const queryClient = useQueryClient();
  const { activeList } = useListContext();
  const reset = useMutation({ mutationFn: () => switchActiveList(queryClient, null) });
  if (!activeList) return null;
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>
        {activeList.smart
          ? `いまは「${activeList.name}」の条件に合うお店だけが対象です。`
          : (message ?? `「${activeList.name}」には、まだ条件に合う店がありません。`)}
      </Text>
      {activeList.smart && (
        <Button
          label="リストの条件を確認する"
          icon="funnel-outline"
          onPress={() => router.push({ pathname: "/smart-list", params: { id: activeList.id } })}
        />
      )}
      <Button
        label={buttonLabel}
        variant="secondary"
        icon="apps-outline"
        onPress={() => reset.mutate()}
        disabled={reset.isPending}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      maxWidth: 160,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    chipScoped: { backgroundColor: c.primary, borderColor: c.primary },
    chipLabel: { fontSize: 13, fontWeight: "700", color: c.sub, flexShrink: 1 },
    chipLabelScoped: { color: c.onPrimary },
    backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      paddingBottom: 32,
      gap: 12,
      maxHeight: "80%",
    },
    title: { fontSize: 18, fontWeight: "800", color: c.ink },
    lead: { fontSize: 13, color: c.sub, lineHeight: 19 },
    intro: { gap: 14, paddingVertical: 4 },
    introText: { fontSize: 14, color: c.body, lineHeight: 21 },
    rows: { flexGrow: 0 },
    rowsContent: { gap: 6 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    rowSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    rowPressed: { opacity: 0.7 },
    rowLabel: { flex: 1, fontSize: 15, fontWeight: "600", color: c.body },
    rowLabelSelected: { color: c.primaryDark, fontWeight: "800" },
    rowFix: { fontSize: 12, fontWeight: "700", color: c.danger },
    rowCount: { fontSize: 12, color: c.faint },
    manage: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    manageLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    notice: {
      gap: 12,
      padding: 16,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.primarySoft,
    },
    noticeText: { fontSize: 14, color: c.body, lineHeight: 21 },
  }),
);
