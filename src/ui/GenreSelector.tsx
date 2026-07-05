import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import type { Genre } from "@/domain/models";
import { TagChip } from "@/ui/TagChip";
import {
  DEFAULT_TAG_COLOR,
  TAG_COLOR_OPTIONS,
  TAG_ICON_OPTIONS,
  type TagIconName,
} from "@/ui/tagIcons";

export interface CreateGenreDraft {
  name: string;
  icon?: TagIconName;
  color: string;
}

/** マスタ未登録の旧データ(自由文字列)も名前だけの選択肢として並べられるようにする。 */
export type GenreOption = Pick<Genre, "name" | "icon" | "color">;

interface GenreSelectorProps {
  options: GenreOption[];
  /** 選択中のジャンル名。空文字=未選択。 */
  value: string;
  onChange: (name: string) => void;
  /** 作成に成功したらGenreを返す(呼出側で選択に反映)。失敗時はnull。 */
  onCreate: (draft: CreateGenreDraft) => Promise<Genre | null>;
  creating: boolean;
}

/** 未選択ジャンルの同時表示上限(TagSelectorと同じ方針)。残りは検索で絞り込む。 */
const MAX_UNSELECTED_VISIBLE = 10;

/**
 * ジャンルの単一選択UI。タグと同様に、検索して見つからなければその場で
 * アイコン(Ioniconsプリセット)と色を選んで新規作成できる。選択中チップの再タップで解除。
 */
export function GenreSelector({ options, value, onChange, onCreate, creating }: GenreSelectorProps) {
  const [query, setQuery] = useState("");
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [icon, setIcon] = useState<TagIconName | undefined>(undefined);
  const [color, setColor] = useState(DEFAULT_TAG_COLOR);

  const trimmedQuery = query.trim();
  const exactMatch = options.some((option) => option.name === trimmedQuery);

  const { visibleOptions, hiddenCount } = useMemo(() => {
    const selected = options.filter((option) => option.name === value);
    const unselectedMatched = options.filter(
      (option) =>
        option.name !== value && (!trimmedQuery || option.name.includes(trimmedQuery)),
    );
    const limited = unselectedMatched.slice(0, MAX_UNSELECTED_VISIBLE);
    return {
      visibleOptions: [...selected, ...limited],
      hiddenCount: unselectedMatched.length - limited.length,
    };
  }, [options, value, trimmedQuery]);

  const resetCreator = () => {
    setQuery("");
    setCreatorOpen(false);
    setIcon(undefined);
    setColor(DEFAULT_TAG_COLOR);
  };

  const submitCreate = async () => {
    const created = await onCreate({ name: trimmedQuery, icon, color });
    if (created) {
      onChange(created.name);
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
        placeholder="ジャンルを検索、なければ新規作成"
        placeholderTextColor={colors.faint}
      />

      <View style={styles.chips}>
        {visibleOptions.map((option) => (
          <TagChip
            key={option.name}
            tag={option}
            selected={option.name === value}
            onPress={() => onChange(option.name === value ? "" : option.name)}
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
        <Text style={styles.emptyHint}>
          他{hiddenCount}件のジャンルは検索で絞り込むと表示されます。
        </Text>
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
