import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import type { MergeableLabelKind } from "@/domain/labelMerge";
import { LabelMergeSheet } from "@/ui/LabelMergeSheet";
import { colors, themedStyles } from "@/ui/theme";
import { TagChip } from "@/ui/TagChip";
import {
  DEFAULT_TAG_COLOR,
  TAG_COLOR_OPTIONS,
  TAG_ICON_OPTIONS,
  type TagIconName,
} from "@/ui/tagIcons";

export interface LabelItem {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  isSystem: boolean;
  restaurantCount: number;
}

export interface LabelManagerProps {
  /** 渡したときだけ、同じ種類のほかのラベルにまとめられる。 */
  kind?: MergeableLabelKind;
  noun: string;
  items: LabelItem[];
  busy: boolean;
  onCreate: (draft: { name: string; icon?: TagIconName; color: string }) => void;
  onUpdate: (id: string, patch: { name: string; icon?: TagIconName; color: string }) => void;
  onDelete: (item: LabelItem) => void;
}

/** ジャンル/エリア/タグ共通の整理エディタ。行タップで編集、上部で新規追加。 */
export function LabelManager({ kind, noun, items, busy, onCreate, onUpdate, onDelete }: LabelManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [merging, setMerging] = useState<LabelItem | null>(null);

  return (
    <View style={styles.container}>
      {adding ? (
        <LabelEditor
          noun={noun}
          busy={busy}
          onCancel={() => setAdding(false)}
          onSubmit={(draft) => {
            onCreate(draft);
            setAdding(false);
          }}
        />
      ) : (
        <Pressable style={styles.addRow} onPress={() => setAdding(true)}>
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.addLabel}>{noun}を追加</Text>
        </Pressable>
      )}

      {items.map((item) =>
        editingId === item.id ? (
          <LabelEditor
            key={item.id}
            noun={noun}
            busy={busy}
            initial={item}
            onCancel={() => setEditingId(null)}
            onDelete={() => onDelete(item)}
            onMerge={kind && items.length > 1 ? () => setMerging(item) : undefined}
            onSubmit={(draft) => {
              onUpdate(item.id, draft);
              setEditingId(null);
            }}
          />
        ) : (
          <Pressable key={item.id} style={styles.row} onPress={() => setEditingId(item.id)}>
            <TagChip tag={item} />
            <View style={styles.rowMeta}>
              <Text style={styles.count}>{item.restaurantCount}店舗</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.faint} />
            </View>
          </Pressable>
        ),
      )}
      {items.length === 0 && !adding && (
        <Text style={styles.empty}>まだ{noun}がありません。上の「追加」から作れます。</Text>
      )}
      {kind && merging && (
        <LabelMergeSheet
          kind={kind}
          noun={noun}
          source={merging}
          items={items}
          onClose={() => setMerging(null)}
        />
      )}
    </View>
  );
}

/** アイコンと色の選択。リストやラベルの編集で共用する。 */
export function LabelLookFields({
  icon,
  color,
  onChangeIcon: setIcon,
  onChangeColor: setColor,
}: {
  icon: TagIconName | undefined;
  color: string;
  onChangeIcon: (icon: TagIconName | undefined) => void;
  onChangeColor: (color: string) => void;
}) {
  return (
    <>
      <Text style={styles.editorLabel}>アイコン</Text>
      <View style={styles.iconGrid}>
        <Pressable
          style={[styles.iconCell, icon === undefined && styles.iconCellOn]}
          onPress={() => setIcon(undefined)}
        >
          <Text style={styles.iconNone}>なし</Text>
        </Pressable>
        {TAG_ICON_OPTIONS.map((n) => (
          <Pressable
            key={n}
            style={[styles.iconCell, icon === n && styles.iconCellOn]}
            onPress={() => setIcon(n)}
          >
            <Ionicons name={n} size={18} color={color} />
          </Pressable>
        ))}
      </View>
      <Text style={styles.editorLabel}>カラー</Text>
      <View style={styles.colorRow}>
        {TAG_COLOR_OPTIONS.map((option) => (
          <Pressable
            key={option}
            style={[styles.colorDot, { backgroundColor: option }, color === option && styles.colorDotOn]}
            onPress={() => setColor(option)}
          />
        ))}
      </View>
    </>
  );
}

function LabelEditor({
  noun,
  busy,
  initial,
  onCancel,
  onSubmit,
  onDelete,
  onMerge,
}: {
  noun: string;
  busy: boolean;
  initial?: LabelItem;
  onCancel: () => void;
  onSubmit: (draft: { name: string; icon?: TagIconName; color: string }) => void;
  onDelete?: () => void;
  onMerge?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState<TagIconName | undefined>(
    (initial?.icon as TagIconName | undefined) ?? undefined,
  );
  const [color, setColor] = useState(initial?.color ?? DEFAULT_TAG_COLOR);
  const trimmed = name.trim();

  return (
    <View style={styles.editor}>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={`${noun}名`}
        placeholderTextColor={colors.faint}
        autoFocus
      />
      <LabelLookFields icon={icon} color={color} onChangeIcon={setIcon} onChangeColor={setColor} />
      <View style={styles.editorActions}>
        <Pressable style={styles.cancelButton} onPress={onCancel}>
          <Text style={styles.cancelLabel}>やめる</Text>
        </Pressable>
        <Pressable
          style={[styles.submitButton, (busy || !trimmed) && styles.disabled]}
          disabled={busy || !trimmed}
          onPress={() => onSubmit({ name: trimmed, icon, color })}
        >
          <Text style={styles.submitLabel}>{initial ? "保存" : "追加"}</Text>
        </Pressable>
      </View>
      {onMerge && (
        <Pressable
          style={styles.deleteLink}
          onPress={onMerge}
          disabled={busy}
          accessibilityRole="button"
        >
          <Ionicons name="git-merge-outline" size={16} color={colors.primaryDark} />
          <Text style={styles.mergeLabel}>ほかの{noun}にまとめる</Text>
        </Pressable>
      )}
      {onDelete && (
        <Pressable style={styles.deleteLink} onPress={onDelete} disabled={busy}>
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.deleteLabel}>この{noun}を削除</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 10 },
    addRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    addLabel: { fontSize: 15, fontWeight: "700", color: c.primary },
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowMeta: { flexDirection: "row", alignItems: "center", gap: 8 },
    count: { fontSize: 12, color: c.sub },
    empty: { fontSize: 13, color: c.faint, paddingVertical: 8 },
    editor: {
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      padding: 12,
      gap: 8,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    editorLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
    iconGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    iconCell: {
      width: 40,
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    iconCellOn: { borderColor: c.primary, borderWidth: 2 },
    iconNone: { fontSize: 10, color: c.faint },
    colorRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    colorDot: { width: 28, height: 28, borderRadius: 14 },
    colorDotOn: { borderWidth: 3, borderColor: c.ink },
    editorActions: { flexDirection: "row", gap: 8, marginTop: 4 },
    cancelButton: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: c.surface,
    },
    cancelLabel: { fontSize: 13, color: c.sub, fontWeight: "600" },
    submitButton: {
      flex: 1,
      backgroundColor: c.ink,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: "center",
    },
    submitLabel: { color: c.surface, fontSize: 13, fontWeight: "700" },
    disabled: { opacity: 0.5 },
    deleteLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      minHeight: 44,
    },
    mergeLabel: { fontSize: 13, fontWeight: "600", color: c.primaryDark },
    deleteLabel: { fontSize: 13, fontWeight: "600", color: c.danger },
  }),
);
