import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { RestaurantSearchCriteria } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { RatingRangeFields } from "@/ui/RatingRangeFields";
import { TagChip } from "@/ui/TagChip";
import { UnknownBudgetSwitch } from "@/ui/UnknownBudgetSwitch";

/**
 * 探すタブの詳細検索ダイアログ (docs/specs/search-tab.md #詳細検索)。
 * 決定モードと同じ属性(エリア/ジャンル/シーン/予算/評価レンジ)に、検索専用の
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

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });

  // エリア/ジャンルはマスタから複数選択で絞る。
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areaMaster } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });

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
          {(areaMaster?.length ?? 0) > 0 && (
            <Section label="エリア">
              {areaMaster!.map((area) => (
                <TagChip
                  key={area.id}
                  tag={area}
                  selected={(draft.areaIds ?? []).includes(area.id)}
                  onPress={() => {
                    const current = draft.areaIds ?? [];
                    const next = current.includes(area.id)
                      ? current.filter((id) => id !== area.id)
                      : [...current, area.id];
                    setDraft({ ...draft, areaIds: next.length > 0 ? next : undefined });
                  }}
                />
              ))}
            </Section>
          )}

          {(genreMaster?.length ?? 0) > 0 && (
            <Section label="ジャンル">
              {genreMaster!.map((genre) => (
                <TagChip
                  key={genre.id}
                  tag={genre}
                  selected={(draft.genreIds ?? []).includes(genre.id)}
                  onPress={() => {
                    const current = draft.genreIds ?? [];
                    const next = current.includes(genre.id)
                      ? current.filter((id) => id !== genre.id)
                      : [...current, genre.id];
                    setDraft({ ...draft, genreIds: next.length > 0 ? next : undefined });
                  }}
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
            {draft.budgetMax !== undefined && (
              <UnknownBudgetSwitch
                excluded={!!draft.excludeUnknownBudget}
                onChange={(excludeUnknownBudget) => setDraft({ ...draft, excludeUnknownBudget })}
              />
            )}
          </Section>

          <Section label="評価で絞る">
            <RatingRangeFields
              value={draft}
              onChange={(patch) => setDraft({ ...draft, ...patch })}
            />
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
            <Chip
              label="お気に入りのみ"
              selected={!!draft.favoriteOnly}
              onPress={() =>
                setDraft({ ...draft, favoriteOnly: draft.favoriteOnly ? undefined : true })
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
