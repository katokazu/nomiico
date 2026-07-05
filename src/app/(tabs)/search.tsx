import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type {
  RestaurantSearchCriteria,
  RestaurantSearchSort,
  RestaurantSearchSortKey,
  SavedSearch,
} from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { describeCriteria, isEmptyCriteria, normalizeCriteria } from "@/domain/searchCriteria";
import { Button } from "@/ui/Button";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { SearchCriteriaDialog } from "@/ui/SearchCriteriaDialog";

/**
 * 探すタブ (docs/specs/search-tab.md)。
 *
 * 初期表示は未アーカイブ全店舗の更新順一覧。既定は店名の部分一致検索で、
 * 詳細検索ダイアログからエリア/ジャンル/シーン/予算/訪問済み/殿堂入りをAND追加できる。
 * 実行した条件は履歴(上限あり)へ、よく使う条件はお気に入りセットとして保存できる。
 */

export default function SearchScreen() {
  const queryClient = useQueryClient();

  // 店名は検索バー、他の属性は詳細ダイアログで編集する。
  const [nameInput, setNameInput] = useState("");
  const [detailCriteria, setDetailCriteria] = useState<RestaurantSearchCriteria>({});
  const [dialogVisible, setDialogVisible] = useState(false);
  const [favoriteNameInput, setFavoriteNameInput] = useState<string | null>(null);
  // ソートは検索条件(履歴保存対象)から独立して保持する。
  const [sort, setSort] = useState<RestaurantSearchSort>(DEFAULT_SORT);
  const [sortDialogVisible, setSortDialogVisible] = useState(false);

  const debouncedName = useDebouncedValue(nameInput, 300);
  const criteria = useMemo(
    () => normalizeCriteria({ ...detailCriteria, nameQuery: debouncedName }),
    [detailCriteria, debouncedName],
  );

  const { data: results, isLoading } = useQuery({
    queryKey: ["restaurants", "search", criteria, sort],
    queryFn: () => localSqliteRepository.restaurants.search(criteria, sort),
  });
  const { data: history } = useQuery({
    queryKey: ["savedSearches", "history"],
    queryFn: () => localSqliteRepository.savedSearches.listHistory(),
  });
  const { data: favorites } = useQuery({
    queryKey: ["savedSearches", "favorites"],
    queryFn: () => localSqliteRepository.savedSearches.listFavorites(),
  });
  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });

  const addHistoryMutation = useMutation({
    mutationFn: (target: RestaurantSearchCriteria) =>
      localSqliteRepository.savedSearches.addHistory(target),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["savedSearches", "history"] }),
  });
  const addFavoriteMutation = useMutation({
    mutationFn: ({ name, target }: { name: string; target: RestaurantSearchCriteria }) =>
      localSqliteRepository.savedSearches.addFavorite(name, target),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["savedSearches", "favorites"] });
      setFavoriteNameInput(null);
    },
  });
  const deleteFavoriteMutation = useMutation({
    mutationFn: (id: string) => localSqliteRepository.savedSearches.deleteFavorite(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["savedSearches", "favorites"] }),
  });

  const recordHistory = (target: RestaurantSearchCriteria) => {
    if (!isEmptyCriteria(target)) {
      addHistoryMutation.mutate(target);
    }
  };

  const applySaved = (saved: SavedSearch) => {
    const { nameQuery, ...detail } = saved.criteria;
    setNameInput(nameQuery ?? "");
    setDetailCriteria(detail);
    recordHistory(saved.criteria);
  };

  const removeDetailCondition = (patch: Partial<RestaurantSearchCriteria>) =>
    setDetailCriteria((current) => normalizeCriteria({ ...current, ...patch }));

  const activeDetailChips = useMemo(
    () => buildDetailChips(detailCriteria, tags ?? [], removeDetailCondition),
    [detailCriteria, tags],
  );

  const confirmDeleteFavorite = (favorite: SavedSearch) =>
    Alert.alert("お気に入り条件を削除", `「${favorite.name}」を削除しますか？`, [
      { text: "キャンセル", style: "cancel" },
      {
        text: "削除",
        style: "destructive",
        onPress: () => deleteFavoriteMutation.mutate(favorite.id),
      },
    ]);

  return (
    <View style={styles.container}>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color="#9CA3AF" />
          <TextInput
            style={styles.searchInput}
            value={nameInput}
            onChangeText={setNameInput}
            onSubmitEditing={() =>
              recordHistory(normalizeCriteria({ ...detailCriteria, nameQuery: nameInput }))
            }
            placeholder="店名で検索"
            returnKeyType="search"
            autoCorrect={false}
          />
          {nameInput.length > 0 && (
            <Pressable onPress={() => setNameInput("")} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color="#9CA3AF" />
            </Pressable>
          )}
        </View>
        <Pressable style={styles.detailButton} onPress={() => setDialogVisible(true)}>
          <Ionicons name="options-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.detailButtonLabel}>詳細</Text>
          {!isEmptyCriteria(detailCriteria) && <View style={styles.detailBadge} />}
        </Pressable>
        {/* 最近見た店から選び直す導線 (閲覧履歴)。 */}
        <Pressable
          style={styles.historyButton}
          onPress={() => router.push("/view-history" as never)}
          hitSlop={4}
        >
          <Ionicons name="time-outline" size={20} color={colors.primaryDark} />
        </Pressable>
      </View>

      {activeDetailChips.length > 0 && (
        <View style={styles.activeChips}>
          {activeDetailChips.map((chip) => (
            <Pressable key={chip.key} style={styles.activeChip} onPress={chip.onRemove}>
              <Text style={styles.activeChipLabel}>{chip.label}</Text>
              <Ionicons name="close" size={13} color={colors.primaryDark} />
            </Pressable>
          ))}
        </View>
      )}

      {!isEmptyCriteria(criteria) && (
        <Pressable style={styles.saveFavoriteLink} onPress={() => setFavoriteNameInput("")}>
          <Ionicons name="star-outline" size={14} color={colors.goldDeep} />
          <Text style={styles.saveFavoriteLabel}>この条件をお気に入りに保存</Text>
        </Pressable>
      )}

      {(favorites?.length ?? 0) > 0 && (
        <SavedSearchStrip
          label="お気に入り条件"
          items={favorites!}
          buildLabel={(item) => item.name ?? describeCriteria(item.criteria, tags ?? [])}
          icon="star"
          iconColor={colors.star}
          onPressItem={applySaved}
          onLongPressItem={confirmDeleteFavorite}
          onDeleteItem={confirmDeleteFavorite}
        />
      )}

      {(history?.length ?? 0) > 0 && (
        <SavedSearchStrip
          label="検索履歴"
          items={history!}
          buildLabel={(item) => describeCriteria(item.criteria, tags ?? [])}
          icon="time-outline"
          iconColor="#6B7280"
          onPressItem={applySaved}
        />
      )}

      <View style={styles.countRow}>
        {!isLoading ? (
          <Text style={styles.count}>
            {isEmptyCriteria(criteria)
              ? `保存済み ${results?.length ?? 0}件`
              : `${results?.length ?? 0}件ヒット`}
          </Text>
        ) : (
          <View />
        )}
        <Pressable style={styles.sortButton} onPress={() => setSortDialogVisible(true)} hitSlop={4}>
          <Ionicons
            name={sort.direction === "asc" ? "arrow-up" : "arrow-down"}
            size={13}
            color={colors.primaryDark}
          />
          <Text style={styles.sortButtonLabel}>{SORT_LABELS[sort.key]}</Text>
        </Pressable>
      </View>
      {!isLoading && (results?.length ?? 0) === 0 && (
        <Text style={styles.empty}>
          {isEmptyCriteria(criteria)
            ? "保存したお店はまだありません。"
            : "条件に合うお店がありません。"}
        </Text>
      )}
      <FlatList
        data={results ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <RestaurantListRow restaurant={item} />}
      />

      <SortDialog
        visible={sortDialogVisible}
        sort={sort}
        onClose={() => setSortDialogVisible(false)}
        onChange={setSort}
      />

      <SearchCriteriaDialog
        visible={dialogVisible}
        initial={detailCriteria}
        onClose={() => setDialogVisible(false)}
        onApply={(applied) => {
          const detail = normalizeCriteria(applied);
          setDetailCriteria(detail);
          setDialogVisible(false);
          recordHistory(normalizeCriteria({ ...detail, nameQuery: nameInput }));
        }}
      />

      <Modal
        visible={favoriteNameInput !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setFavoriteNameInput(null)}
      >
        <View style={styles.favoriteBackdrop}>
          <View style={styles.favoriteCard}>
            <Text style={styles.favoriteTitle}>お気に入り条件として保存</Text>
            <Text style={styles.favoriteCriteria}>{describeCriteria(criteria, tags ?? [])}</Text>
            <TextInput
              style={styles.favoriteInput}
              value={favoriteNameInput ?? ""}
              onChangeText={setFavoriteNameInput}
              placeholder="例: 金曜のデート候補"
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
                  addFavoriteMutation.mutate({ name: favoriteNameInput ?? "", target: criteria })
                }
                disabled={addFavoriteMutation.isPending || !(favoriteNameInput ?? "").trim()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const DEFAULT_SORT: RestaurantSearchSort = { key: "updatedAt", direction: "desc" };

const SORT_LABELS: Record<RestaurantSearchSortKey, string> = {
  createdAt: "登録日時",
  updatedAt: "更新日時",
  desireLevel: "行きたい度",
  favoriteLevel: "お気に入り度",
  personalRating: "個人的評価",
  budget: "予算",
  lastVisitedAt: "最終訪問日",
};

const SORT_KEYS = Object.keys(SORT_LABELS) as RestaurantSearchSortKey[];

/**
 * ソート選択ダイアログ。項目タップで選択(方向は維持)、選択中の項目を
 * もう一度タップすると昇順/降順が切り替わる。
 */
function SortDialog({
  visible,
  sort,
  onClose,
  onChange,
}: {
  visible: boolean;
  sort: RestaurantSearchSort;
  onClose: () => void;
  onChange: (sort: RestaurantSearchSort) => void;
}) {
  const pick = (key: RestaurantSearchSortKey) => {
    if (sort.key === key) {
      onChange({ key, direction: sort.direction === "asc" ? "desc" : "asc" });
      return;
    }
    onChange({ key, direction: sort.direction });
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={styles.sortBackdrop} onPress={onClose}>
        <View style={styles.sortSheet}>
          <Text style={styles.sortTitle}>並べ替え</Text>
          <Text style={styles.sortHint}>選択中の項目をもう一度タップで昇順/降順を切替</Text>
          {SORT_KEYS.map((key) => {
            const selected = sort.key === key;
            return (
              <Pressable
                key={key}
                style={[styles.sortRow, selected && styles.sortRowSelected]}
                onPress={() => pick(key)}
              >
                <Text style={[styles.sortRowLabel, selected && styles.sortRowLabelSelected]}>
                  {SORT_LABELS[key]}
                </Text>
                {selected && (
                  <View style={styles.sortDirection}>
                    <Ionicons
                      name={sort.direction === "asc" ? "arrow-up" : "arrow-down"}
                      size={14}
                      color={colors.primaryDark}
                    />
                    <Text style={styles.sortDirectionLabel}>
                      {sort.direction === "asc" ? "昇順" : "降順"}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </Pressable>
    </Modal>
  );
}

/** お気に入り/履歴の横スクロールチップ列。 */
function SavedSearchStrip({
  label,
  items,
  buildLabel,
  icon,
  iconColor,
  onPressItem,
  onLongPressItem,
  onDeleteItem,
}: {
  label: string;
  items: SavedSearch[];
  buildLabel: (item: SavedSearch) => string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  iconColor: string;
  onPressItem: (item: SavedSearch) => void;
  onLongPressItem?: (item: SavedSearch) => void;
  onDeleteItem?: (item: SavedSearch) => void;
}) {
  return (
    <View style={styles.strip}>
      <Text style={styles.stripLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.stripChips}>
          {items.map((item) => (
            <View key={item.id} style={styles.stripChip}>
              <Pressable
                style={styles.stripChipMain}
                onPress={() => onPressItem(item)}
                onLongPress={onLongPressItem ? () => onLongPressItem(item) : undefined}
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

interface DetailChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** 適用中の詳細条件をチップ化する。タップで個別解除。 */
function buildDetailChips(
  criteria: RestaurantSearchCriteria,
  tags: { id: string; name: string }[],
  remove: (patch: Partial<RestaurantSearchCriteria>) => void,
): DetailChip[] {
  const chips: DetailChip[] = [];
  if (criteria.area) {
    chips.push({ key: "area", label: criteria.area, onRemove: () => remove({ area: undefined }) });
  }
  if (criteria.genre) {
    chips.push({
      key: "genre",
      label: criteria.genre,
      onRemove: () => remove({ genre: undefined }),
    });
  }
  for (const tagId of criteria.tagIds ?? []) {
    const tag = tags.find((candidate) => candidate.id === tagId);
    if (tag) {
      chips.push({
        key: `tag-${tagId}`,
        label: tag.name,
        onRemove: () => remove({ tagIds: (criteria.tagIds ?? []).filter((id) => id !== tagId) }),
      });
    }
  }
  if (criteria.budgetMax !== undefined) {
    const option = BUDGET_FILTER_OPTIONS.find((candidate) => candidate.max === criteria.budgetMax);
    chips.push({
      key: "budget",
      label: option?.label ?? `〜${criteria.budgetMax}円`,
      onRemove: () => remove({ budgetMax: undefined }),
    });
  }
  if (criteria.visitedOnly) {
    chips.push({
      key: "visited",
      label: "訪問済みのみ",
      onRemove: () => remove({ visitedOnly: undefined }),
    });
  }
  if (criteria.hallOfFameOnly) {
    chips.push({
      key: "hallOfFame",
      label: "殿堂入りのみ",
      onRemove: () => remove({ hallOfFameOnly: undefined }),
    });
  }
  return chips;
}

/** 入力が落ち着いてから検索を発行するためのデバウンス。 */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 12 },
  searchRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#FFFFFF",
  },
  searchInput: { flex: 1, fontSize: 15, padding: 0 },
  detailButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  detailButtonLabel: { fontSize: 14, fontWeight: "700", color: colors.primaryDark },
  historyButton: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  detailBadge: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
    position: "absolute",
    top: -3,
    right: -3,
  },
  activeChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  activeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.primarySoft,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  activeChipLabel: { fontSize: 13, fontWeight: "600", color: colors.primaryDark },
  saveFavoriteLink: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  saveFavoriteLabel: { fontSize: 13, fontWeight: "600", color: colors.goldDeep },
  strip: { gap: 6 },
  stripLabel: { fontSize: 12, fontWeight: "700", color: "#6B7280" },
  stripChips: { flexDirection: "row", gap: 8 },
  stripChip: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    borderRadius: 999,
    maxWidth: 220,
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
  stripChipLabel: { fontSize: 13, fontWeight: "600", color: "#374151", flexShrink: 1 },
  stripDeleteButton: { paddingHorizontal: 10, paddingVertical: 8 },
  count: { fontSize: 12, fontWeight: "700", color: "#6B7280" },
  countRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sortButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.surface,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  sortButtonLabel: { fontSize: 12, fontWeight: "700", color: colors.primaryDark },
  sortBackdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  sortSheet: {
    alignSelf: "stretch",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  sortTitle: { fontSize: 16, fontWeight: "800" },
  sortHint: { fontSize: 12, color: "#9CA3AF", marginBottom: 4 },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  sortRowSelected: { backgroundColor: colors.primarySoft },
  sortRowLabel: { fontSize: 14, fontWeight: "600", color: "#374151" },
  sortRowLabelSelected: { color: colors.primaryDark },
  sortDirection: { flexDirection: "row", alignItems: "center", gap: 4 },
  sortDirectionLabel: { fontSize: 13, fontWeight: "700", color: colors.primaryDark },
  empty: { fontSize: 14, color: "#6B7280", textAlign: "center", marginTop: 24 },
  list: { gap: 10, paddingBottom: 24 },
  favoriteBackdrop: {
    flex: 1,
    backgroundColor: "rgba(17, 24, 39, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  favoriteCard: {
    alignSelf: "stretch",
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  favoriteTitle: { fontSize: 16, fontWeight: "800" },
  favoriteCriteria: { fontSize: 13, color: "#6B7280" },
  favoriteInput: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  favoriteActions: { gap: 8 },
});
