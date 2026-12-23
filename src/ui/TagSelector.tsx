import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import type { Tag } from "@/domain/models";
import { TagChip } from "@/ui/TagChip";
import {
  DEFAULT_TAG_COLOR,
  TAG_COLOR_OPTIONS,
  TAG_ICON_OPTIONS,
  type TagIconName,
} from "@/ui/tagIcons";

export interface CreateTagDraft {
  name: string;
  icon?: TagIconName;
  color: string;
}

/** TagSelectorが実際に使うのはid/name/icon/colorのみ。Tag/Genre/Areaはいずれも構造的に代入可能。 */
export type LabelOption = Pick<Tag, "id" | "name" | "icon" | "color">;

interface TagSelectorProps {
  tags: LabelOption[];
  selectedIds: string[];
  onToggle: (tagId: string) => void;
  /** 作成に成功したらTagを返す(呼出側で選択に加える)。失敗時はnull。 */
  onCreate: (draft: CreateTagDraft) => Promise<LabelOption | null>;
  creating: boolean;
  /** 最近使った順のID。未選択の候補をこの順で先に出す (docs/specs/save-and-browse.md A7)。 */
  recentIds?: string[];
  placeholder?: string;
}

/** 未選択タグの同時表示上限。タグが増えても画面を占有しないよう、残りは検索で辿り着く。 */
const MAX_UNSELECTED_VISIBLE = 10;

/**
 * 検索と追加を兼ねるタグ選択UI (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * タグが増えても検索で辿り着ける。検索に一致するタグが無ければその場で
 * アイコン(Ioniconsプリセット)と色を選んで作成できる。選択中のタグは常に表示する。
 */
export function TagSelector({
  tags,
  selectedIds,
  onToggle,
  onCreate,
  creating,
  recentIds,
  placeholder = "タグを検索、なければ新規作成",
}: TagSelectorProps) {
  const [query, setQuery] = useState("");
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [icon, setIcon] = useState<TagIconName | undefined>(undefined);
  const [color, setColor] = useState(DEFAULT_TAG_COLOR);

  const trimmedQuery = query.trim();
  const exactMatch = tags.some((tag) => tag.name === trimmedQuery);

  // 選択中は検索に一致しなくても常に表示し、解除できるようにする。
  // 未選択は最大MAX_UNSELECTED_VISIBLE件まで表示し、あふれた分は件数だけ知らせる。
  const { visibleTags, hiddenCount } = useMemo(() => {
    const selected = tags.filter((tag) => selectedIds.includes(tag.id));
    const unselectedMatched = sortByRecent(
      tags.filter(
        (tag) =>
          !selectedIds.includes(tag.id) && (!trimmedQuery || tag.name.includes(trimmedQuery)),
      ),
      recentIds,
    );
    const limited = unselectedMatched.slice(0, MAX_UNSELECTED_VISIBLE);
    return {
      visibleTags: [...selected, ...limited],
      hiddenCount: unselectedMatched.length - limited.length,
    };
  }, [tags, selectedIds, trimmedQuery, recentIds]);

  const resetCreator = () => {
    setQuery("");
    setCreatorOpen(false);
    setIcon(undefined);
    setColor(DEFAULT_TAG_COLOR);
  };

  const submitCreate = async () => {
    const created = await onCreate({ name: trimmedQuery, icon, color });
    if (created) {
      resetCreator();
    }
  };

  return (
    <View style={styles.container}>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setCreatorOpen(false);
        }}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
      />

      <View style={styles.chips}>
        {visibleTags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            selected={selectedIds.includes(tag.id)}
            onPress={() => onToggle(tag.id)}
          />
        ))}
        {!!trimmedQuery && !exactMatch && !creatorOpen && (
          <Pressable style={styles.createChip} onPress={() => setCreatorOpen(true)}>
            <Ionicons name="add" size={14} color={colors.primaryDark} />
            <Text style={styles.createChipLabel}>「{trimmedQuery}」を作成</Text>
          </Pressable>
        )}
      </View>

      {hiddenCount > 0 && (
        <Text style={styles.emptyHint}>他{hiddenCount}件のタグは検索で絞り込むと表示されます。</Text>
      )}

      {!!trimmedQuery && visibleTags.length === 0 && !creatorOpen && (
        <Text style={styles.emptyHint}>一致するタグがありません。上のボタンから作成できます。</Text>
      )}

      {creatorOpen && !!trimmedQuery && (
        <View style={styles.creator}>
          <Text style={styles.creatorLabel}>アイコン</Text>
          <View style={styles.iconGrid}>
            <Pressable
              style={[styles.iconCell, icon === undefined && styles.iconCellOn]}
              onPress={() => setIcon(undefined)}
            >
              <Text style={styles.iconNone}>なし</Text>
            </Pressable>
            {TAG_ICON_OPTIONS.map((name) => (
              <Pressable
                key={name}
                style={[styles.iconCell, icon === name && styles.iconCellOn]}
                onPress={() => setIcon(name)}
              >
                <Ionicons name={name} size={18} color={color} />
              </Pressable>
            ))}
          </View>

          <Text style={styles.creatorLabel}>カラー</Text>
          <View style={styles.colorRow}>
            {TAG_COLOR_OPTIONS.map((option) => (
              <Pressable
                key={option}
                style={[
                  styles.colorDot,
                  { backgroundColor: option },
                  color === option && styles.colorDotOn,
                ]}
                onPress={() => setColor(option)}
              />
            ))}
          </View>

          <View style={styles.creatorActions}>
            <Pressable style={styles.cancelButton} onPress={resetCreator}>
              <Text style={styles.cancelLabel}>やめる</Text>
            </Pressable>
            <Pressable
              style={[styles.submitButton, creating && styles.disabled]}
              onPress={submitCreate}
              disabled={creating}
            >
              <Text style={styles.submitLabel}>「{trimmedQuery}」を追加</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

/** 最近使ったものを先頭へ。それ以外は元の順を保つ。消えたタグのIDは自然に無視される。 */
export function sortByRecent<T extends { id: string }>(items: T[], recentIds: string[] = []): T[] {
  const rank = new Map(recentIds.map((id, index) => [id, index]));
  return [...items].sort(
    // Infinity 同士の引き算は NaN になるため、件数を「順位なし」の値として使う。
    (a, b) => (rank.get(a.id) ?? recentIds.length) - (rank.get(b.id) ?? recentIds.length),
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 8 },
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
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    createChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.primarySoft,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    createChipLabel: { fontSize: 13, color: c.primaryDark, fontWeight: "600" },
    emptyHint: { fontSize: 12, color: c.faint },
    creator: {
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      padding: 12,
      gap: 8,
    },
    creatorLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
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
    creatorActions: { flexDirection: "row", gap: 8, marginTop: 4 },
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
  }),
);
