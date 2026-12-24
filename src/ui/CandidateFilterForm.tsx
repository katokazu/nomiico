import { Ionicons } from "@expo/vector-icons";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { Modal } from "@/ui/AppModal";
import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import {
  describeCandidateFilter,
  isEmptyCandidateFilter,
  normalizeCandidateFilter,
} from "@/domain/candidateFilterCriteria";
import { suggestRelaxations } from "@/domain/criteriaParts";
import type { CandidateFilter, CandidateQueryOptions, SavedSearch } from "@/domain/models";
import { toSearchCriteria } from "@/domain/shortcuts";
import { useConditionRequestStore } from "@/state/conditionRequestStore";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { Button } from "@/ui/Button";
import { CriteriaFields } from "@/ui/CriteriaFields";
import { ActiveListEmptyNotice } from "@/ui/ListSwitcher";
import { LoadError } from "@/ui/LoadError";
import { RelaxSuggestions } from "@/ui/RelaxSuggestions";

/**
 * 決定モード共通の条件選択フォーム (docs/specs/decide-flow.md #共通-候補抽出)。
 *
 * 条件はすべて任意。エリア/ジャンルはマスタ(areas/genres)からの複数選択でareaIds/genreIdsとして渡し、
 * シーンはsituationカテゴリのタグをtagIdsとして渡す。人数は絞り込みに使える店舗データが無いためMVPでは出さない。
 * 訪問済みは既定で含み、「訪問済みを除く」または「訪問済みのみ」で絞れる。候補ゼロ時は各条件を1つ外した
 * 場合の件数を計算して緩和を提案し、保存導線へフォールバックする (#edge-cases)。
 */

interface CandidateFilterFormProps {
  filter: CandidateFilter;
  onChangeFilter: (filter: CandidateFilter) => void;
  submitLabel: string;
  buildCountText: (count: number) => string;
  onSubmit: () => void;
  submitting: boolean;
  /** 実行ボタン直前に差し込むモード固有のUI(ガチャの抽選モード選択など)。 */
  aboveSubmit?: ReactNode;
  /** 条件の前に置く、画面固有の案内(前回の条件・検索結果からの件数など)。 */
  header?: ReactNode;
  /** 候補をこの範囲に限る(検索結果・満席時の選び直し)。条件は範囲をさらに狭めるだけ。 */
  scope?: Pick<CandidateQueryOptions, "restaurantIds" | "excludeIds">;
}

export function CandidateFilterForm({
  filter,
  onChangeFilter,
  submitLabel,
  buildCountText,
  onSubmit,
  submitting,
  aboveSubmit,
  header,
  scope,
}: CandidateFilterFormProps) {
  const queryClient = useQueryClient();
  const [favoriteNameInput, setFavoriteNameInput] = useState<string | null>(null);

  const lookups = useCriteriaLookups();

  const {
    data: candidateCount,
    isLoading,
    isError,
    isPlaceholderData,
    refetch,
  } = useQuery({
    // 条件を続けて変えても、件数が消えたり0件の案内が点滅したりしない (PERF05)。
    placeholderData: keepPreviousData,
    queryKey: ["restaurants", "candidates", filter, "count", scope],
    queryFn: () => localSqliteRepository.restaurants.countCandidates(filter, scope),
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
    queryKey: ["restaurants", "candidates", filter, "relax", scope],
    enabled: candidateCount === 0,
    queryFn: () =>
      suggestRelaxations(filter, (next) =>
        localSqliteRepository.restaurants.countCandidates(next, scope),
      ),
  });

  return (
    <>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        {header}
        <View style={styles.leadRow}>
          <Text style={styles.lead}>条件はすべて任意です。選ぶほど候補が絞られます。</Text>
          {!isEmptyCandidateFilter(filter) && (
            <Pressable onPress={() => onChangeFilter({})} hitSlop={10} accessibilityRole="button">
              <Text style={styles.clear}>条件をクリア</Text>
            </Pressable>
          )}
        </View>

        {(favorites?.length ?? 0) > 0 && (
          <SavedFilterStrip
            label="お気に入り条件"
            items={favorites!}
            buildLabel={(item) =>
              item.name ??
              describeCandidateFilter(item.criteria, lookups)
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
              describeCandidateFilter(item.criteria, lookups)
            }
            icon="time-outline"
            iconColor={colors.sub}
            onPressItem={applySaved}
          />
        )}

      <CriteriaFields mode="decision" value={filter} onChange={onChangeFilter} />

      {isError && <LoadError onRetry={() => void refetch()} />}

      {candidateCount === 0 && (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>この条件に合う候補がありません</Text>
          {/* いま選んでいるリストのせいで足りないときは、「すべて」から探す道を出す(docs/specs/lists.md)。 */}
          {!scope?.restaurantIds && <ActiveListEmptyNotice buttonLabel="「すべて」から探す" />}
          <RelaxSuggestions
            suggestions={relaxSuggestions ?? []}
            current={filter}
            onChange={onChangeFilter}
          />
          {relaxSuggestions?.length === 0 && !scope?.restaurantIds && (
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
      {!isEmptyCandidateFilter(filter) && !scope?.restaurantIds && (
        <Pressable
          style={styles.saveFavoriteLink}
          onPress={() => {
            useConditionRequestStore.setState({
              shortcut: { criteria: toSearchCriteria(filter), target: "gacha" },
            });
            router.push("/shortcut-form");
          }}
        >
          <Ionicons name="flash-outline" size={14} color={colors.goldDeep} />
          <Text style={styles.saveFavoriteLabel}>この条件をホームのショートカットにする</Text>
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
          disabled={!candidateCount || isPlaceholderData || submitting}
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
              {describeCandidateFilter(filter, lookups)}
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

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    container: { padding: 20, gap: 16, paddingBottom: 32 },
    leadRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    lead: { flex: 1, fontSize: 13, color: c.sub },
    clear: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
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
    empty: { backgroundColor: c.surfaceAlt, borderRadius: 16, padding: 16, gap: 10 },
    emptyTitle: { fontSize: 15, fontWeight: "700", color: c.ink },
    emptyBody: { fontSize: 13, color: c.body },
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
