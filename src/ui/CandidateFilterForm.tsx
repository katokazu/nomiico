import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import {
  describeCandidateFilter,
  isEmptyCandidateFilter,
  normalizeCandidateFilter,
} from "@/domain/candidateFilterCriteria";
import type { CandidateFilter, SavedSearch } from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { Button } from "@/ui/Button";
import { TagChip } from "@/ui/TagChip";

/**
 * 決定モード共通の条件選択フォーム (docs/specs/decide-flow.md #共通-候補抽出)。
 *
 * 条件はすべて任意。エリア/ジャンルはマスタ(areas/genres)からの複数選択でareaIds/genreIdsとして渡し、
 * シーンはsituationカテゴリのタグをtagIdsとして渡す。人数は絞り込みに使える店舗データが無いためMVPでは出さない。
 * 訪問済みは既定で含み、「訪問済みを除く」または「訪問済みのみ」で絞れる。候補ゼロ時は各条件を1つ外した
 * 場合の件数を計算して緩和を提案し、保存導線へフォールバックする (#edge-cases)。
 */

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

/** 候補ゼロ時に1つずつ外して件数を提案するフィルタ条件 (docs/specs/decide-flow.md #edge-cases)。 */
type RelaxKey =
  | "areaIds"
  | "genreIds"
  | "budgetMax"
  | "tagIds"
  | "hallOfFame"
  | "excludeVisited"
  | "visitedOnly"
  | "desireRange"
  | "favoriteRange"
  | "ratingRange";

/** 緩和候補ごとの表示名と、その条件だけを外したフィルタの作り方。 */
const RELAX_RULES: Record<
  RelaxKey,
  { label: string; isActive: (filter: CandidateFilter) => boolean; strip: (filter: CandidateFilter) => CandidateFilter }
> = {
  areaIds: {
    label: "エリア",
    isActive: (filter) => (filter.areaIds?.length ?? 0) > 0,
    strip: ({ areaIds: _a, ...rest }) => rest,
  },
  genreIds: {
    label: "ジャンル",
    isActive: (filter) => (filter.genreIds?.length ?? 0) > 0,
    strip: ({ genreIds: _g, ...rest }) => rest,
  },
  budgetMax: {
    label: "予算",
    isActive: (filter) => filter.budgetMax !== undefined,
    strip: ({ budgetMax: _budgetMax, ...rest }) => rest,
  },
  tagIds: {
    label: "シーン/タグ",
    isActive: (filter) => (filter.tagIds?.length ?? 0) > 0,
    strip: ({ tagIds: _tagIds, ...rest }) => rest,
  },
  hallOfFame: {
    label: "殿堂入り",
    isActive: (filter) => filter.hallOfFame !== undefined,
    strip: ({ hallOfFame: _hallOfFame, ...rest }) => rest,
  },
  excludeVisited: {
    label: "訪問済みを除く",
    isActive: (filter) => filter.excludeVisited !== undefined,
    strip: ({ excludeVisited: _excludeVisited, ...rest }) => rest,
  },
  visitedOnly: {
    label: "訪問済みのみ",
    isActive: (filter) => filter.visitedOnly !== undefined,
    strip: ({ visitedOnly: _visitedOnly, ...rest }) => rest,
  },
  desireRange: {
    label: "行きたい度",
    isActive: (filter) =>
      filter.desireLevelMin !== undefined || filter.desireLevelMax !== undefined,
    strip: ({ desireLevelMin: _min, desireLevelMax: _max, ...rest }) => rest,
  },
  favoriteRange: {
    label: "お気に入り度",
    isActive: (filter) =>
      filter.favoriteLevelMin !== undefined || filter.favoriteLevelMax !== undefined,
    strip: ({ favoriteLevelMin: _min, favoriteLevelMax: _max, ...rest }) => rest,
  },
  ratingRange: {
    label: "個人的評価",
    isActive: (filter) =>
      filter.personalRatingMin !== undefined || filter.personalRatingMax !== undefined,
    strip: ({ personalRatingMin: _min, personalRatingMax: _max, ...rest }) => rest,
  },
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
  /** 実行ボタン直前に差し込むモード固有のUI(ガチャの抽選モード選択など)。 */
  aboveSubmit?: ReactNode;
}

export function CandidateFilterForm({
  filter,
  onChangeFilter,
  submitLabel,
  buildCountText,
  onSubmit,
  submitting,
  aboveSubmit,
}: CandidateFilterFormProps) {
  const queryClient = useQueryClient();
  const [favoriteNameInput, setFavoriteNameInput] = useState<string | null>(null);

  // エリア/ジャンルはマスタから複数選択で絞る。
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areaMaster } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });

  const { data: candidateCount, isLoading } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "count"],
    queryFn: () => localSqliteRepository.restaurants.countCandidates(filter),
  });

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const { data: history } = useQuery({
    queryKey: ["savedSearches", "decision", "history"],
    queryFn: () => localSqliteRepository.savedSearches.listDecisionHistory(),
  });
  const { data: favorites } = useQuery({
    queryKey: ["savedSearches", "decision", "favorites"],
    queryFn: () => localSqliteRepository.savedSearches.listDecisionFavorites(),
  });

  const addHistoryMutation = useMutation({
    mutationFn: (target: CandidateFilter) =>
      localSqliteRepository.savedSearches.addDecisionHistory(target),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["savedSearches", "decision", "history"] }),
  });
  const addFavoriteMutation = useMutation({
    mutationFn: ({ name, target }: { name: string; target: CandidateFilter }) =>
      localSqliteRepository.savedSearches.addDecisionFavorite(name, target),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["savedSearches", "decision", "favorites"] });
      setFavoriteNameInput(null);
    },
  });
  const deleteFavoriteMutation = useMutation({
    mutationFn: (id: string) => localSqliteRepository.savedSearches.deleteFavorite(id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["savedSearches", "decision", "favorites"] }),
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

  const recordHistory = (target: CandidateFilter) => {
    if (!isEmptyCandidateFilter(target)) {
      addHistoryMutation.mutate(target);
    }
  };

  const applySaved = (saved: SavedSearch<CandidateFilter>) => {
    const next = normalizeCandidateFilter(saved.criteria);
    onChangeFilter(next);
    recordHistory(next);
  };

  const confirmDeleteFavorite = (favorite: SavedSearch<CandidateFilter>) =>
    Alert.alert("お気に入り条件を削除", `「${favorite.name}」を削除しますか？`, [
      { text: "キャンセル", style: "cancel" },
      {
        text: "削除",
        style: "destructive",
        onPress: () => deleteFavoriteMutation.mutate(favorite.id),
      },
    ]);

  const handleSubmit = () => {
    recordHistory(filter);
    onSubmit();
  };

  // 候補ゼロ時: 各条件(訪問状態の絞り込みを含む)を1つ外した場合の件数を計算して緩和を提案する。
  const { data: relaxSuggestions } = useQuery({
    queryKey: ["restaurants", "candidates", filter, "relax"],
    enabled: candidateCount === 0,
    queryFn: async () => {
      const suggestions: RelaxSuggestion[] = [];
      for (const rule of Object.values(RELAX_RULES)) {
        if (!rule.isActive(filter)) {
          continue;
        }
        const nextFilter = rule.strip(filter);
        const count = await localSqliteRepository.restaurants.countCandidates(nextFilter);
        if (count > 0) {
          suggestions.push({ label: `${rule.label}条件を外す`, count, nextFilter });
        }
      }
      return suggestions;
    },
  });

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <Text style={styles.lead}>条件はすべて任意です。選ぶほど候補が絞られます。</Text>

        {(favorites?.length ?? 0) > 0 && (
          <SavedFilterStrip
            label="お気に入り条件"
            items={favorites!}
            buildLabel={(item) =>
              item.name ??
              describeCandidateFilter(item.criteria, {
                tags: tags ?? [],
                genres: genreMaster ?? [],
                areas: areaMaster ?? [],
              })
            }
            icon="star"
            iconColor={colors.star}
            onPressItem={applySaved}
            onDeleteItem={confirmDeleteFavorite}
          />
        )}

        {(history?.length ?? 0) > 0 && (
          <SavedFilterStrip
            label="条件履歴"
            items={history!}
            buildLabel={(item) =>
              describeCandidateFilter(item.criteria, {
                tags: tags ?? [],
                genres: genreMaster ?? [],
                areas: areaMaster ?? [],
              })
            }
            icon="time-outline"
            iconColor={colors.sub}
            onPressItem={applySaved}
          />
        )}

      {(areaMaster?.length ?? 0) > 0 && (
        <FilterSection label="エリア">
          {areaMaster!.map((area) => (
            <TagChip
              key={area.id}
              tag={area}
              selected={(filter.areaIds ?? []).includes(area.id)}
              onPress={() => {
                const current = filter.areaIds ?? [];
                const next = current.includes(area.id)
                  ? current.filter((id) => id !== area.id)
                  : [...current, area.id];
                onChangeFilter({ ...filter, areaIds: next.length > 0 ? next : undefined });
              }}
            />
          ))}
        </FilterSection>
      )}

      {(genreMaster?.length ?? 0) > 0 && (
        <FilterSection label="ジャンル">
          {genreMaster!.map((genre) => (
            <TagChip
              key={genre.id}
              tag={genre}
              selected={(filter.genreIds ?? []).includes(genre.id)}
              onPress={() => {
                const current = filter.genreIds ?? [];
                const next = current.includes(genre.id)
                  ? current.filter((id) => id !== genre.id)
                  : [...current, genre.id];
                onChangeFilter({ ...filter, genreIds: next.length > 0 ? next : undefined });
              }}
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

      <FilterSection label="評価で絞る">
        <View style={styles.ratingRanges}>
          <Text style={styles.ratingHint}>
            左端の薄いアイコンが0です。下限0・上限5は指定なしです。
          </Text>
          {RATING_RANGE_METRICS.map((metric) => (
            <RatingRangeRow
              key={metric.minKey}
              metric={metric}
              min={filter[metric.minKey]}
              max={filter[metric.maxKey]}
              onChange={(min, max) =>
                onChangeFilter({ ...filter, [metric.minKey]: min, [metric.maxKey]: max })
              }
            />
          ))}
        </View>
      </FilterSection>

      <FilterSection label="その他">
        <Chip
          label="訪問済みを除く"
          selected={!!filter.excludeVisited}
          onPress={() =>
            onChangeFilter({
              ...filter,
              excludeVisited: filter.excludeVisited ? undefined : true,
              visitedOnly: undefined,
            })
          }
        />
        <Chip
          label="訪問済みのみ"
          selected={!!filter.visitedOnly}
          onPress={() =>
            onChangeFilter({
              ...filter,
              visitedOnly: filter.visitedOnly ? undefined : true,
              excludeVisited: undefined,
            })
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

      {candidateCount === 0 && (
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

      {!isEmptyCandidateFilter(filter) && (
        <Pressable style={styles.saveFavoriteLink} onPress={() => setFavoriteNameInput("")}>
          <Ionicons name="star-outline" size={14} color={colors.goldDeep} />
          <Text style={styles.saveFavoriteLabel}>この条件をお気に入りに保存</Text>
        </Pressable>
      )}

      {aboveSubmit}

      <View style={styles.footer}>
        {!isLoading && candidateCount !== undefined && candidateCount > 0 && (
          <Text style={styles.count}>{buildCountText(candidateCount)}</Text>
        )}
        <Button
          label={submitLabel}
          onPress={handleSubmit}
          disabled={!candidateCount || submitting}
        />
      </View>
      </ScrollView>

      <Modal
        visible={favoriteNameInput !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setFavoriteNameInput(null)}
      >
        <View style={styles.favoriteBackdrop}>
          <View style={styles.favoriteCard}>
            <Text style={styles.favoriteTitle}>お気に入り条件として保存</Text>
            <Text style={styles.favoriteCriteria}>
              {describeCandidateFilter(filter, {
                tags: tags ?? [],
                genres: genreMaster ?? [],
                areas: areaMaster ?? [],
              })}
            </Text>
            <TextInput
              style={styles.favoriteInput}
              value={favoriteNameInput ?? ""}
              onChangeText={setFavoriteNameInput}
              placeholder="例: 金曜夜の候補"
              placeholderTextColor={colors.faint}
              autoFocus
            />
            <View style={styles.favoriteActions}>
              <Button
                label="キャンセル"
                variant="secondary"
                onPress={() => setFavoriteNameInput(null)}
              />
              <Button
                label="保存"
                onPress={() =>
                  addFavoriteMutation.mutate({
                    name: favoriteNameInput ?? "",
                    target: filter,
                  })
                }
                disabled={addFavoriteMutation.isPending || !(favoriteNameInput ?? "").trim()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function SavedFilterStrip({
  label,
  items,
  buildLabel,
  icon,
  iconColor,
  onPressItem,
  onDeleteItem,
}: {
  label: string;
  items: SavedSearch<CandidateFilter>[];
  buildLabel: (item: SavedSearch<CandidateFilter>) => string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconColor: string;
  onPressItem: (item: SavedSearch<CandidateFilter>) => void;
  onDeleteItem?: (item: SavedSearch<CandidateFilter>) => void;
}) {
  return (
    <View style={styles.strip}>
      <Text style={styles.stripLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.stripChips}>
          {items.map((item) => (
            <View key={item.id} style={styles.stripChip}>
              <Pressable
                // 削除ボタンが無いチップは右端までテキストが伸びるので、右paddingを足して
                // 文字がはみ出して見えないようにする。
                style={[styles.stripChipMain, !onDeleteItem && styles.stripChipMainNoDelete]}
                onPress={() => onPressItem(item)}
              >
                <Ionicons name={icon} size={13} color={iconColor} />
                <Text style={styles.stripChipLabel} numberOfLines={1}>
                  {buildLabel(item)}
                </Text>
              </Pressable>
              {onDeleteItem && (
                <Pressable
                  style={styles.stripDeleteButton}
                  onPress={() => onDeleteItem(item)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`${buildLabel(item)}を削除`}
                >
                  <Ionicons name="close" size={13} color={colors.faint} />
                </Pressable>
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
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

/** 評価レンジ条件の対象。CandidateFilterのmin/maxキーと表示シンボルの対応。 */
const RATING_RANGE_METRICS = [
  {
    label: "行きたい度",
    icon: "walk" as const,
    offIcon: "walk-outline" as const,
    color: colors.walk,
    minKey: "desireLevelMin" as const,
    maxKey: "desireLevelMax" as const,
  },
  {
    label: "お気に入り度",
    icon: "heart" as const,
    offIcon: "heart-outline" as const,
    color: colors.heart,
    minKey: "favoriteLevelMin" as const,
    maxKey: "favoriteLevelMax" as const,
  },
  {
    label: "個人的評価",
    icon: "star" as const,
    offIcon: "star-outline" as const,
    color: colors.star,
    minKey: "personalRatingMin" as const,
    maxKey: "personalRatingMax" as const,
  },
];

const RATING_STEPS = [1, 2, 3, 4, 5];

/**
 * 1指標分の評価レンジ選択。下限0/上限5は「指定なし」としてundefinedに落とす。
 * 下限>上限にならないよう、交差する選択はもう一方を同じ値へ引き寄せる。
 */
function RatingRangeRow({
  metric,
  min,
  max,
  onChange,
}: {
  metric: (typeof RATING_RANGE_METRICS)[number];
  min: number | undefined;
  max: number | undefined;
  onChange: (min: number | undefined, max: number | undefined) => void;
}) {
  const effectiveMin = min ?? 0;
  const effectiveMax = max ?? 5;

  const pickMin = (value: number) => {
    const nextMax = value > effectiveMax ? value : effectiveMax;
    onChange(value === 0 ? undefined : value, nextMax === 5 ? undefined : nextMax);
  };
  const pickMax = (value: number) => {
    const nextMin = value < effectiveMin ? value : effectiveMin;
    onChange(nextMin === 0 ? undefined : nextMin, value === 5 ? undefined : value);
  };

  return (
    <View style={styles.ratingRow}>
      <View style={styles.ratingLabelRow}>
        <Ionicons name={metric.icon} size={15} color={metric.color} />
        <Text style={styles.ratingLabel}>{metric.label}</Text>
        {(min !== undefined || max !== undefined) && (
          <Text style={styles.ratingSummary}>
            {effectiveMin}〜{effectiveMax}
          </Text>
        )}
      </View>
      <RatingBoundPicker label="下限" metric={metric} selected={effectiveMin} onPick={pickMin} />
      <RatingBoundPicker label="上限" metric={metric} selected={effectiveMax} onPick={pickMax} />
    </View>
  );
}

function RatingBoundPicker({
  label,
  metric,
  selected,
  onPick,
}: {
  label: string;
  metric: (typeof RATING_RANGE_METRICS)[number];
  selected: number;
  onPick: (value: number) => void;
}) {
  return (
    <View style={styles.ratingBoundRow}>
      <Text style={styles.ratingBoundLabel}>{label}</Text>
      <Pressable
        onPress={() => onPick(0)}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`${metric.label}${label}を0にする`}
        style={[styles.ratingZeroButton, selected === 0 && styles.ratingZeroButtonSelected]}
      >
        <Ionicons
          name={metric.offIcon}
          size={18}
          color={selected === 0 ? metric.color : colors.ratingOff}
        />
      </Pressable>
      <View style={styles.ratingMeter}>
        {RATING_STEPS.map((step) => (
          <Pressable
            key={step}
            onPress={() => onPick(step)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${metric.label}${label}を${step}にする`}
            style={styles.ratingIconButton}
          >
            <Ionicons
              name={step <= selected ? metric.icon : metric.offIcon}
              size={20}
              color={step <= selected ? metric.color : colors.ratingOff}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    container: { padding: 20, gap: 16, paddingBottom: 32 },
    lead: { fontSize: 13, color: c.sub },
    strip: { gap: 6 },
    stripLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
    stripChips: { flexDirection: "row", gap: 8 },
    stripChip: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 999,
      maxWidth: 230,
      overflow: "hidden",
    },
    stripChipMain: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingLeft: 12,
      paddingVertical: 7,
      flexShrink: 1,
    },
    stripChipMainNoDelete: { paddingRight: 12 },
    stripChipLabel: { fontSize: 13, fontWeight: "600", color: c.body, flexShrink: 1 },
    stripDeleteButton: { paddingHorizontal: 10, paddingVertical: 8 },
    saveFavoriteLink: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
    },
    saveFavoriteLabel: { fontSize: 13, fontWeight: "600", color: c.goldDeep },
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
    ratingRanges: { width: "100%", gap: 14 },
    ratingHint: { fontSize: 12, color: c.faint },
    ratingRow: { gap: 6 },
    ratingLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    ratingLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    ratingSummary: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    ratingBoundRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    ratingBoundLabel: { width: 32, fontSize: 12, fontWeight: "600", color: c.sub },
    ratingZeroButton: {
      width: 30,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 15,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    ratingZeroButtonSelected: {
      borderColor: c.primaryBorder,
      backgroundColor: c.primarySoft,
    },
    ratingMeter: { flexDirection: "row", alignItems: "center", gap: 2 },
    ratingIconButton: {
      width: 28,
      height: 30,
      alignItems: "center",
      justifyContent: "center",
    },
    empty: { backgroundColor: c.surfaceAlt, borderRadius: 16, padding: 16, gap: 10 },
    emptyTitle: { fontSize: 15, fontWeight: "700", color: c.ink },
    emptyBody: { fontSize: 13, color: c.body },
    relaxRow: {
      backgroundColor: c.surface,
      borderRadius: 10,
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    relaxText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    footer: { gap: 8, marginTop: 8 },
    count: { fontSize: 13, fontWeight: "700", color: c.body, textAlign: "center" },
    favoriteBackdrop: {
      flex: 1,
      backgroundColor: c.backdrop,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
    },
    favoriteCard: {
      alignSelf: "stretch",
      backgroundColor: c.surface,
      borderRadius: 16,
      padding: 20,
      gap: 12,
    },
    favoriteTitle: { fontSize: 16, fontWeight: "800", color: c.ink },
    favoriteCriteria: { fontSize: 13, color: c.sub },
    favoriteInput: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      color: c.ink,
    },
    favoriteActions: { gap: 8 },
  }),
);
