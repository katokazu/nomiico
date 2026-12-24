import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { RestaurantList } from "@/domain/models";
import { showProUpsell } from "@/services/entitlement/upsell";
import { TagChip } from "@/ui/TagChip";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 店がどのリストに入っているかのチップ列 (docs/specs/lists.md #作成・編集)。
 * 店舗詳細と登録/編集フォームで共通に使う。タップで付け外しする。
 * 出し入れは Pro。Pro でないときは所属の表示だけにして、タップで Pro 案内を出す
 * (Pro でなくなっても所属は保持する。データを人質にしない)。
 */
export function ListMembershipChips({
  lists,
  selectedIds,
  editable,
  onToggle,
}: {
  lists: RestaurantList[];
  selectedIds: string[];
  editable: boolean;
  onToggle: (listId: string) => void;
}) {
  const selected = new Set(selectedIds);
  const visible = editable ? lists : lists.filter((list) => selected.has(list.id));
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {visible.map((list) => (
          <TagChip
            key={list.id}
            tag={list}
            size="sm"
            selected={selected.has(list.id)}
            onPress={editable ? () => onToggle(list.id) : () => showProUpsell("lists")}
          />
        ))}
      </View>
      {!editable && (
        <Pressable style={styles.lockRow} onPress={() => showProUpsell("lists")} hitSlop={14}>
          <Ionicons name="lock-closed-outline" size={13} color={colors.faint} />
          <Text style={styles.lockText}>リストへの出し入れは Pro の機能です</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    lockRow: { flexDirection: "row", alignItems: "center", gap: 4 },
    lockText: { fontSize: 12, color: c.faint },
  }),
);
