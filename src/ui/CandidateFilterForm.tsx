import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { CandidateFilter } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { TagChip } from "@/ui/TagChip";

/**
 * 決定モード共通の条件選択フォーム (docs/specs/decide-flow.md #共通-候補抽出)。
 *
 * 条件はすべて任意。エリア/ジャンルは未アーカイブ店舗のdistinct値、シーンはsituation
 * カテゴリのタグをtagIdsとして渡す。人数は絞り込みに使える店舗データが無いためMVPでは出さない。
 * 訪問済みは既定で含み、「訪問済みは除く」で除外できる。候補ゼロ時は各条件を1つ外した
 * 場合の件数を計算して緩和を提案し、保存導線へフォールバックする (#edge-cases)。
 */

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

/** 候補ゼロ時に1つずつ外して件数を提案するフィルタ条件 (docs/specs/decide-flow.md #edge-cases)。 */
type RelaxKey = "area" | "genre" | "budgetMax" | "tagIds" | "hallOfFame" | "excludeVisited";
const RELAX_LABELS: Record<RelaxKey, string> = {
  area: "エリア",
  genre: "ジャンル",
  budgetMax: "予算",
  tagIds: "シーン/タグ",
  hallOfFame: "殿堂入り",
  excludeVisited: "訪問済み除外",
};

interface RelaxSuggestion {
  label: string;
  count: number;
  nextFilter: CandidateFilter;
}

interface CandidateFilterFormProps {
  filter: CandidateFilter;
  onChangeFilter: (filter: CandidateFilter) => void;
  submitLabel: string;
  buildCountText: (count: number) => string;
  onSubmit: () => void;
  submitting: boolean;
}

export function CandidateFilterForm({
  filter,
  onChangeFilter,
  submitLabel,
  buildCountText,
  onSubmit,
  submitting,
}: CandidateFilterFormProps) {
  // フィルタ選択肢の導出元(未アーカイブ全体)。エリア/ジャンルは保存済みデータのdistinct値。
  const { data: allPool } = useQuery({
    queryKey: ["restaurants", "candidates", {}],
    queryFn: () => localSqliteRepository.restaurants.pickCandidates({}),
  });

  const { data: pool, isLoading } = useQuery({
    queryKey: ["restaurants", "candidates", filter],
    queryFn: () => localSqliteRepository.restaurants.pickCandidates(filter),
  });

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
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

  // ジャンルはマスタのアイコン/色で表示する(マスタ未登録の旧データは名前のみ)。
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const genreVisuals = useMemo(
    () => new Map((genreMaster ?? []).map((genre) => [genre.name, genre])),
    [genreMaster],
  );

  const areas = useMemo(() => distinct((allPool ?? []).map((r) => r.area)), [allPool]);
  const genres = useMemo(() => distinct((allPool ?? []).map((r) => r.genre)), [allPool]);

  // 候補ゼロ時: 各条件(訪問済み除外を含む)を1つ外した場合の件数を計算して緩和を提案する。
  const { data: relaxSuggestions } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "relax"],
    enabled: pool?.length === 0,
    queryFn: async () => {
      const suggestions: RelaxSuggestion[] = [];
      const activeKeys = (Object.keys(RELAX_LABELS) as RelaxKey[]).filter((key) =>
        key === "tagIds" ? (filter.tagIds?.length ?? 0) > 0 : filter[key] !== undefined,
      );
      for (const key of activeKeys) {
        const nextFilter = { ...filter };
        delete nextFilter[key];
        const count = (await localSqliteRepository.restaurants.pickCandidates(nextFilter)).length;
        if (count > 0) {
          suggestions.push({ label: `${RELAX_LABELS[key]}条件を外す`, count, nextFilter });
        }
      }
      return suggestions;
    },
  });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.lead}>条件はすべて任意です。選ぶほど候補が絞られます。</Text>

      {areas.length > 0 && (
        <FilterSection label="エリア">
          {areas.map((area) => (
            <Chip
              key={area}
              label={area}
              selected={filter.area === area}
              onPress={() =>
                onChangeFilter({ ...filter, area: filter.area === area ? undefined : area })
              }
            />
          ))}
        </FilterSection>
      )}

      {genres.length > 0 && (
        <FilterSection label="ジャンル">
          {genres.map((genre) => (
            <TagChip
              key={genre}
              tag={genreVisuals.get(genre) ?? { name: genre }}
              selected={filter.genre === genre}
              onPress={() =>
                onChangeFilter({ ...filter, genre: filter.genre === genre ? undefined : genre })
              }
            />
          ))}
        </FilterSection>
      )}

      {sceneTags.length > 0 && (
        <FilterSection label="シーン">
          {sceneTags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              selected={(filter.tagIds ?? []).includes(tag.id)}
              onPress={() => {
                const current = filter.tagIds ?? [];
                const next = current.includes(tag.id)
                  ? current.filter((id) => id !== tag.id)
                  : [...current, tag.id];
                onChangeFilter({ ...filter, tagIds: next.length > 0 ? next : undefined });
              }}
            />
          ))}
        </FilterSection>
      )}

      {generalTags.length > 0 && (
        <FilterSection label="タグ">
          {generalTags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              selected={(filter.tagIds ?? []).includes(tag.id)}
              onPress={() => {
                const current = filter.tagIds ?? [];
                const next = current.includes(tag.id)
                  ? current.filter((id) => id !== tag.id)
                  : [...current, tag.id];
                onChangeFilter({ ...filter, tagIds: next.length > 0 ? next : undefined });
              }}
            />
          ))}
        </FilterSection>
      )}

      <FilterSection label="予算">
        {BUDGET_FILTER_OPTIONS.map((option) => (
          <Chip
            key={option.max}
            label={option.label}
            selected={filter.budgetMax === option.max}
            onPress={() =>
              onChangeFilter({
                ...filter,
                budgetMax: filter.budgetMax === option.max ? undefined : option.max,
              })
            }
          />
        ))}
      </FilterSection>

      <FilterSection label="その他">
        <Chip
          label="訪問済みは除く"
          selected={!!filter.excludeVisited}
          onPress={() =>
            onChangeFilter({ ...filter, excludeVisited: filter.excludeVisited ? undefined : true })
          }
        />
        <Chip
          label="殿堂入りのみ"
          selected={!!filter.hallOfFame}
          onPress={() =>
            onChangeFilter({ ...filter, hallOfFame: filter.hallOfFame ? undefined : true })
          }
        />
      </FilterSection>

      {pool?.length === 0 && (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>この条件に合う候補がありません</Text>
          {(relaxSuggestions ?? []).map((suggestion) => (
            <Pressable
              key={suggestion.label}
              style={styles.relaxRow}
              onPress={() => onChangeFilter(suggestion.nextFilter)}
            >
              <Text style={styles.relaxText}>
                {suggestion.label}と{suggestion.count}店
              </Text>
            </Pressable>
          ))}
          {relaxSuggestions?.length === 0 && (
            <>
              <Text style={styles.emptyBody}>保存済みの候補がまだ足りないようです。</Text>
              <Button label="お店を登録" onPress={() => router.push("/restaurant-form")} />
            </>
          )}
        </View>
      )}

      <View style={styles.footer}>
        {!isLoading && pool && pool.length > 0 && (
          <Text style={styles.count}>{buildCountText(pool.length)}</Text>
        )}
        <Button
          label={submitLabel}
          onPress={onSubmit}
          disabled={!pool || pool.length === 0 || submitting}
        />
      </View>
    </ScrollView>
  );
}

function FilterSection({ label, children }: { label: string; children: ReactNode }) {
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

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: 20, gap: 16, paddingBottom: 32 },
  lead: { fontSize: 13, color: "#6B7280" },
  section: { gap: 8 },
  sectionLabel: { fontSize: 13, fontWeight: "700", color: "#374151" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    backgroundColor: "#FFFFFF",
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  chipLabel: { fontSize: 13, fontWeight: "600", color: "#4B5563" },
  chipLabelSelected: { color: colors.primaryDark },
  empty: { backgroundColor: "#F3F4F6", borderRadius: 16, padding: 16, gap: 10 },
  emptyTitle: { fontSize: 15, fontWeight: "700" },
  emptyBody: { fontSize: 13, color: "#4B5563" },
  relaxRow: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  relaxText: { fontSize: 14, fontWeight: "700", color: colors.primaryDark },
  footer: { gap: 8, marginTop: 8 },
  count: { fontSize: 13, fontWeight: "700", color: "#374151", textAlign: "center" },
});
