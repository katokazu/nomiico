import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { RestaurantSearchCriteria } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { TagChip } from "@/ui/TagChip";

/**
 * 探すタブの詳細検索ダイアログ (docs/specs/search-tab.md #詳細検索)。
 * 決定モードと同じ属性(エリア/ジャンル/シーン/予算)に、検索専用の
 * 訪問状態(除外/のみ)/殿堂入りのみを加えたAND条件を組み立てて返す。
 * 店名(nameQuery)は画面側の検索バーが持つためここでは扱わない。
 */

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

interface SearchCriteriaDialogProps {
  visible: boolean;
  initial: RestaurantSearchCriteria;
  onClose: () => void;
  onApply: (criteria: RestaurantSearchCriteria) => void;
}

export function SearchCriteriaDialog({
  visible,
  initial,
  onClose,
  onApply,
}: SearchCriteriaDialogProps) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* 開くたびに再マウントし、適用中条件から編集を始める。 */}
      {visible && <SearchCriteriaSheet initial={initial} onClose={onClose} onApply={onApply} />}
    </Modal>
  );
}

function SearchCriteriaSheet({
  initial,
  onClose,
  onApply,
}: Omit<SearchCriteriaDialogProps, "visible">) {
  const [draft, setDraft] = useState<RestaurantSearchCriteria>(initial);

  // 選択肢の導出元は未アーカイブ全店舗(訪問済み含む)のdistinct値。
  const { data: allRestaurants } = useQuery({
    queryKey: ["restaurants", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });
  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });

  // ジャンルはマスタのアイコン/色で表示する(マスタ未登録の旧データは名前のみ)。
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const genreVisuals = useMemo(
    () => new Map((genreMaster ?? []).map((genre) => [genre.name, genre])),
    [genreMaster],
  );

  const areas = useMemo(
    () => distinct((allRestaurants ?? []).map((r) => r.area)),
    [allRestaurants],
  );
  const genres = useMemo(
    () => distinct((allRestaurants ?? []).map((r) => r.genre)),
    [allRestaurants],
  );
  const sceneTags = useMemo(
    () =>
      (tags ?? [])
        .filter((tag) => tag.category === "situation")
        .sort((a, b) => sceneOrder(a.name) - sceneOrder(b.name)),
    [tags],
  );
  const generalTags = useMemo(
    () =>
      (tags ?? [])
        .filter((tag) => tag.category !== "situation")
        .sort((a, b) => a.name.localeCompare(b.name, "ja")),
    [tags],
  );

  return (
    <View style={styles.backdrop}>
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title}>詳細検索</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.close}>閉じる</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {areas.length > 0 && (
            <Section label="エリア">
              {areas.map((area) => (
                <Chip
                  key={area}
                  label={area}
                  selected={draft.area === area}
                  onPress={() =>
                    setDraft({ ...draft, area: draft.area === area ? undefined : area })
                  }
                />
              ))}
            </Section>
          )}

          {genres.length > 0 && (
            <Section label="ジャンル">
              {genres.map((genre) => (
                <TagChip
                  key={genre}
                  tag={genreVisuals.get(genre) ?? { name: genre }}
                  selected={draft.genre === genre}
                  onPress={() =>
                    setDraft({ ...draft, genre: draft.genre === genre ? undefined : genre })
                  }
                />
              ))}
            </Section>
          )}

          {sceneTags.length > 0 && (
            <Section label="シーン">
              {sceneTags.map((tag) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  selected={(draft.tagIds ?? []).includes(tag.id)}
                  onPress={() => {
                    const current = draft.tagIds ?? [];
                    const next = current.includes(tag.id)
                      ? current.filter((id) => id !== tag.id)
                      : [...current, tag.id];
                    setDraft({ ...draft, tagIds: next.length > 0 ? next : undefined });
                  }}
                />
              ))}
            </Section>
          )}

          {generalTags.length > 0 && (
            <Section label="タグ">
              {generalTags.map((tag) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  selected={(draft.tagIds ?? []).includes(tag.id)}
                  onPress={() => {
                    const current = draft.tagIds ?? [];
                    const next = current.includes(tag.id)
                      ? current.filter((id) => id !== tag.id)
                      : [...current, tag.id];
                    setDraft({ ...draft, tagIds: next.length > 0 ? next : undefined });
                  }}
                />
              ))}
            </Section>
          )}

          <Section label="予算">
            {BUDGET_FILTER_OPTIONS.map((option) => (
              <Chip
                key={option.max}
                label={option.label}
                selected={draft.budgetMax === option.max}
                onPress={() =>
                  setDraft({
                    ...draft,
                    budgetMax: draft.budgetMax === option.max ? undefined : option.max,
                  })
                }
              />
            ))}
          </Section>

          <Section label="その他">
            <Chip
              label="訪問済みを除く"
              selected={!!draft.excludeVisited}
              onPress={() =>
                setDraft({
                  ...draft,
                  excludeVisited: draft.excludeVisited ? undefined : true,
                  visitedOnly: undefined,
                })
              }
            />
            <Chip
              label="訪問済みのみ"
              selected={!!draft.visitedOnly}
              onPress={() =>
                setDraft({
                  ...draft,
                  visitedOnly: draft.visitedOnly ? undefined : true,
                  excludeVisited: undefined,
                })
              }
            />
            <Chip
              label="殿堂入りのみ"
              selected={!!draft.hallOfFameOnly}
              onPress={() =>
                setDraft({ ...draft, hallOfFameOnly: draft.hallOfFameOnly ? undefined : true })
              }
            />
          </Section>
        </ScrollView>

        <View style={styles.footer}>
          <Button label="条件をクリア" variant="secondary" onPress={() => setDraft({})} />
          <Button label="この条件で検索" onPress={() => onApply(draft)} />
        </View>
      </View>
    </View>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, selected && styles.chipSelected]}>
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

function distinct(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => !!value))];
}

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: c.backdrop, justifyContent: "flex-end" },
    sheet: {
      maxHeight: "88%",
      backgroundColor: c.surface,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      paddingBottom: 24,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingVertical: 16,
      borderBottomWidth: 1,
      borderBottomColor: c.surfaceAlt,
    },
    title: { fontSize: 17, fontWeight: "800", color: c.ink },
    close: { fontSize: 14, fontWeight: "600", color: c.sub },
    body: { padding: 20, gap: 16 },
    section: { gap: 8 },
    sectionLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    chipSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    chipLabel: { fontSize: 13, fontWeight: "600", color: c.body },
    chipLabelSelected: { color: c.primaryDark },
    footer: { paddingHorizontal: 20, paddingTop: 12, gap: 10 },
  }),
);
