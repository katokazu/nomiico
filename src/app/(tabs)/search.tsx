import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  type ListRenderItem,
} from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type {
  Restaurant,
  RestaurantSearchCriteria,
  RestaurantSearchSort,
  RestaurantSearchSortKey,
  SavedSearch,
} from "@/domain/models";
import { BUDGET_FILTER_OPTIONS } from "@/domain/priceRange";
import { RATING_RANGE_ENTRIES } from "@/domain/ratingRange";
import { describeCriteria, isEmptyCriteria, normalizeCriteria } from "@/domain/searchCriteria";
import { describeSearchMatch } from "@/domain/searchText";
import { showProUpsell } from "@/services/entitlement/upsell";
import { useGachaRequestStore } from "@/state/gachaRequestStore";
import { usePreferences, useSetPreference } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { showArchivedToast } from "@/ui/archiveToast";
import { BulkLabelSheet } from "@/ui/BulkLabelSheet";
import { Button } from "@/ui/Button";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { ActiveListEmptyNotice, ListPickerSheet, ListSwitcherChip } from "@/ui/ListSwitcher";
import { LoadError } from "@/ui/LoadError";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { SearchCriteriaDialog } from "@/ui/SearchCriteriaDialog";
import { showToast } from "@/ui/Toast";
import { useKeepListPosition } from "@/ui/useKeepListPosition";
import { useListContext } from "@/ui/useListContext";
import { useRestaurantRowActions } from "@/ui/useRestaurantRowActions";
import { ViewModeSwitch } from "@/ui/ViewModeSwitch";

/**
 * 探すタブ (docs/specs/search-tab.md)。
 *
 * 初期表示は未アーカイブ全店舗の更新順一覧。既定は店名の部分一致検索で、
 * 「すべての項目」に切り替えると住所・メモ・ラベルも探す。詳細検索ダイアログからエリア/ジャンル/シーン/予算/訪問状態/殿堂入りをAND追加できる。
 * 表示中の結果はそのままガチャの対象にできる(docs/adr/0016-search-to-decision.md)。
 * 実行した条件は履歴(上限あり)へ、よく使う条件はお気に入りセットとして保存できる。
 */

export default function SearchScreen() {
  const queryClient = useQueryClient();

  // 店名は検索バー、他の属性は詳細ダイアログで編集する。
  const [nameInput, setNameInput] = useState("");
  // 実際に検索する文字。入力が落ち着いてから確定し、消したときだけは待たずに確定する。
  const [committedName, setCommittedName] = useState("");
  const commitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [searchAll, setSearchAll] = useState(false);
  const [detailCriteria, setDetailCriteria] = useState<RestaurantSearchCriteria>({});
  const [dialogVisible, setDialogVisible] = useState(false);
  const [favoriteNameInput, setFavoriteNameInput] = useState<string | null>(null);
  // ソートは検索条件(履歴保存対象)から独立して保持する。
  const preferences = usePreferences();
  const setPreference = useSetPreference();
  const sort = validSort(preferences?.searchSort);
  const viewMode = preferences?.viewMode;
  const [sortDialogVisible, setSortDialogVisible] = useState(false);
  // まとめて削除/アーカイブの選択モード。ヘッダの「…」メニューから入る。
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [listPickerVisible, setListPickerVisible] = useState(false);
  const navigation = useNavigation();
  const { isPro } = useListContext();

  const [labelSheetVisible, setLabelSheetVisible] = useState(false);
  const putGachaRequest = useGachaRequestStore((state) => state.put);
  const listRef = useRef<FlatList<Restaurant>>(null);
  const keepPosition = useKeepListPosition(listRef, viewMode);

  /** wait=falseなら、待っている古い入力を捨ててすぐ検索する。 */
  const changeName = (text: string, { wait }: { wait: boolean }) => {
    clearTimeout(commitTimer.current);
    setNameInput(text);
    if (wait && text.trim()) {
      commitTimer.current = setTimeout(() => setCommittedName(text), 300);
    } else {
      setCommittedName(text);
    }
  };
  useEffect(() => () => clearTimeout(commitTimer.current), []);

  const buildCriteria = (detail: RestaurantSearchCriteria, nameQuery: string) =>
    normalizeCriteria({ ...detail, nameQuery, searchScope: searchAll ? "all" : undefined });
  const criteria = useMemo(
    () =>
      normalizeCriteria({
        ...detailCriteria,
        nameQuery: committedName,
        searchScope: searchAll ? "all" : undefined,
      }),
    [detailCriteria, committedName, searchAll],
  );

  // 条件や並び順を変えたら先頭から見せる。詳細から戻っただけでは動かさない。
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [criteria, sort.key, sort.direction]);

  const { data: results, isLoading, isError, refetch } = useQuery({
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
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areaMaster } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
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

  const startBulk = (action: BulkAction) => {
    setBulkAction(action);
    setSelectedIds(new Set());
  };
  const exitBulk = () => {
    setBulkAction(null);
    setSelectedIds(new Set());
  };
  // 行に渡すコールバックは参照を固定する(RestaurantListRowのReact.memoを効かせるため)。
  const toggleSelect = useCallback(
    (id: string) =>
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      }),
    [],
  );

  // ヘッダ右はいまのリストのチップ(docs/specs/lists.md)と「…」メニュー。
  // メニューからまとめて操作の選択モードに入る。
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRight}>
          <ListSwitcherChip />
          <HeaderMenuButton
            items={[
              {
                icon: "albums-outline",
                label: "まとめてリストに追加",
                onPress: () => (isPro ? startBulk("list") : showProUpsell("lists")),
              },
              {
                icon: "pricetags-outline",
                label: "まとめてタグ・エリアを付ける",
                onPress: () => startBulk("label"),
              },
              {
                icon: "trash-outline",
                label: "まとめて削除",
                color: colors.danger,
                onPress: () => startBulk("delete"),
              },
              {
                icon: "archive-outline",
                label: "まとめてアーカイブ",
                onPress: () => startBulk("archive"),
              },
            ]}
          />
        </View>
      ),
    });
  }, [navigation, isPro]);

  const bulkMutation = useSingleMutation<void, { action: "delete" | "archive"; ids: string[] }>({
    mutationFn: async ({ action, ids }) => {
      // 選択件数ぶんの書き込みを1コミットにまとめる(1件ずつのコミットだと件数に比例して待たされる)。
      await localSqliteRepository.transaction(async () => {
        for (const id of ids) {
          if (action === "delete") {
            await localSqliteRepository.restaurants.delete(id);
          } else {
            await localSqliteRepository.restaurants.setArchived(id, true);
          }
        }
      });
    },
    onSuccess: (_result, { action, ids }) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      if (action === "delete") {
        // 店舗削除は訪問記録もカスケードで消えるため、記録タブのページングを取り直す。
        refreshVisitQueries(queryClient);
      } else {
        // アーカイブは記録の件数を変えないので、読み込み済みページはそのままでよい。
        queryClient.invalidateQueries({ queryKey: ["visits"] });
        showArchivedToast(queryClient, ids);
      }
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      exitBulk();
    },
    onError: () => {
      Alert.alert("操作に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const addLabelsMutation = useSingleMutation<
    void,
    { ids: string[]; labels: { areaIds: string[]; tagIds: string[] } }
  >({
    mutationFn: ({ ids, labels }) => localSqliteRepository.restaurants.addLabels(ids, labels),
    onSuccess: (_result, { ids }) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["tags"] });
      queryClient.invalidateQueries({ queryKey: ["areas"] });
      setLabelSheetVisible(false);
      exitBulk();
      showToast(`${ids.length}件に付けました`);
    },
    onError: () => {
      Alert.alert("付けられませんでした", "どのお店にも付けていません。もう一度お試しください。");
    },
  });

  const addToListMutation = useSingleMutation<void, { listId: string; ids: string[] }>({
    mutationFn: async ({ listId, ids }) => {
      await localSqliteRepository.lists.addRestaurantsToList(listId, ids);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["lists"] });
      setListPickerVisible(false);
      exitBulk();
    },
    onError: () => {
      Alert.alert("追加できませんでした", "しばらくしてからもう一度お試しください。");
    },
  });

  const confirmBulk = () => {
    if (!bulkAction || selectedIds.size === 0) {
      return;
    }
    if (bulkAction === "list") {
      setListPickerVisible(true);
      return;
    }
    if (bulkAction === "label") {
      setLabelSheetVisible(true);
      return;
    }
    const count = selectedIds.size;
    Alert.alert(
      bulkAction === "delete" ? "まとめて削除" : "まとめてアーカイブ",
      bulkAction === "delete"
        ? `選択した${count}件のお店を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`
        : `選択した${count}件のお店をアーカイブしますか？`,
      [
        { text: "キャンセル", style: "cancel" },
        {
          text: bulkAction === "delete" ? "削除" : "アーカイブ",
          style: bulkAction === "delete" ? "destructive" : "default",
          onPress: () =>
            bulkMutation.mutate({ action: bulkAction, ids: [...selectedIds] }),
        },
      ],
    );
  };

  const recordHistory = (target: RestaurantSearchCriteria) => {
    if (!isEmptyCriteria(target)) {
      addHistoryMutation.mutate(target);
    }
  };

  const applySaved = (saved: SavedSearch) => {
    const { nameQuery, searchScope, ...detail } = saved.criteria;
    changeName(nameQuery ?? "", { wait: false });
    setSearchAll(searchScope === "all");
    setDetailCriteria(detail);
    recordHistory(saved.criteria);
  };

  const removeDetailCondition = (patch: Partial<RestaurantSearchCriteria>) =>
    setDetailCriteria((current) => normalizeCriteria({ ...current, ...patch }));

  const clearAllConditions = () => {
    changeName("", { wait: false });
    setDetailCriteria({});
  };

  /** 画面に描いた行だけでなく、いまの条件に合う全店を渡す。検索語は渡さない。 */
  const startGacha = () => {
    const request = putGachaRequest({
      source: "search",
      restaurantIds: (results ?? []).map((restaurant) => restaurant.id),
    });
    router.push({ pathname: "/decide/gacha", params: { request } });
  };
  const inputSettled = nameInput.trim() === committedName.trim();

  const activeDetailChips = useMemo(
    () =>
      buildDetailChips(
        detailCriteria,
        tags ?? [],
        genreMaster ?? [],
        areaMaster ?? [],
        removeDetailCondition,
      ),
    [detailCriteria, tags, genreMaster, areaMaster],
  );

  // 店名入力は1打鍵ごとにこの画面を再レンダーする。renderItemの参照が毎回変わると
  // 表示中の全行が作り直されるため、依存が変わったときだけ作り直す。
  const rowActions = useRestaurantRowActions({
    undoFavoriteRemoval: !!detailCriteria.favoriteOnly,
  });
  const matchQuery = criteria.searchScope === "all" ? criteria.nameQuery : undefined;
  const renderItem = useCallback<ListRenderItem<Restaurant>>(
    ({ item }) => (
      <RestaurantListRow
        restaurant={item}
        selectionMode={bulkAction !== null}
        selected={selectedIds.has(item.id)}
        onToggleSelect={toggleSelect}
        viewMode={viewMode}
        matchText={describeSearchMatch(item, matchQuery)}
        actions={rowActions}
      />
    ),
    [bulkAction, selectedIds, toggleSelect, rowActions, viewMode, matchQuery],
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
          <Ionicons name="search" size={16} color={colors.faint} />
          <TextInput
            style={styles.searchInput}
            value={nameInput}
            onChangeText={(text) => changeName(text, { wait: true })}
            onSubmitEditing={() => {
              changeName(nameInput, { wait: false });
              recordHistory(buildCriteria(detailCriteria, nameInput));
            }}
            placeholder={searchAll ? "店名・住所・メモ・タグなど" : "店名で検索"}
            placeholderTextColor={colors.faint}
            returnKeyType="search"
            autoCorrect={false}
          />
          {nameInput.length > 0 && (
            <Pressable
              onPress={() => changeName("", { wait: false })}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="検索する文字を消す"
            >
              <Ionicons name="close-circle" size={16} color={colors.faint} />
            </Pressable>
          )}
        </View>
        <Pressable style={styles.detailButton} onPress={() => setDialogVisible(true)}>
          <Ionicons name="options-outline" size={18} color={colors.primaryDark} />
          <Text style={styles.detailButtonLabel}>詳細</Text>
          {!isEmptyCriteria(detailCriteria) && <View style={styles.detailBadge} />}
        </Pressable>
      </View>

      {nameInput.length > 0 && (
        <View style={styles.scopeRow} accessibilityRole="radiogroup">
          {[
            { label: "店名のみ", all: false },
            { label: "すべての項目", all: true },
          ].map((option) => (
            <Pressable
              key={option.label}
              style={[styles.scope, searchAll === option.all && styles.scopeOn]}
              onPress={() => setSearchAll(option.all)}
              accessibilityRole="radio"
              accessibilityState={{ checked: searchAll === option.all }}
            >
              <Text style={[styles.scopeLabel, searchAll === option.all && styles.scopeLabelOn]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      {bulkAction && (
        <View style={styles.bulkHint}>
          <Ionicons
            name={BULK_LABELS[bulkAction].icon}
            size={15}
            color={bulkAction === "delete" ? colors.danger : colors.primaryDark}
          />
          <Text style={styles.bulkHintText}>{BULK_LABELS[bulkAction].hint}</Text>
        </View>
      )}
      <FlatList
        ref={listRef}
        data={results ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        renderItem={renderItem}
        {...keepPosition}
        ListHeaderComponent={
          <View style={styles.listHeader}>
      {activeDetailChips.length > 0 && (
        <View style={styles.activeChips}>
          {activeDetailChips.map((chip) => (
            <Pressable
              key={chip.key}
              style={styles.activeChip}
              onPress={chip.onRemove}
              accessibilityRole="button"
              accessibilityLabel={`${chip.label}を解除`}
            >
              <Text style={styles.activeChipLabel}>{chip.label}</Text>
              <Ionicons name="close" size={13} color={colors.primaryDark} />
            </Pressable>
          ))}
          <Pressable onPress={clearAllConditions} hitSlop={8} style={styles.clearAll}>
            <Text style={styles.clearAllLabel}>すべて解除</Text>
          </Pressable>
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
          buildLabel={(item) =>
            item.name ??
            describeCriteria(item.criteria, {
              tags: tags ?? [],
              genres: genreMaster ?? [],
              areas: areaMaster ?? [],
            })
          }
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
          buildLabel={(item) =>
            describeCriteria(item.criteria, {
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

      <View style={styles.countRow}>
        {results ? (
          <Text style={styles.count}>
            {isEmptyCriteria(criteria)
              ? `保存済み ${results?.length ?? 0}件`
              : `${results?.length ?? 0}件ヒット`}
          </Text>
        ) : (
          <View />
        )}
        <View style={styles.countTools}>
          <ViewModeSwitch />
        <Pressable style={styles.sortButton} onPress={() => setSortDialogVisible(true)} hitSlop={4}>
          <Ionicons
            name={sort.direction === "asc" ? "arrow-up" : "arrow-down"}
            size={13}
            color={colors.primaryDark}
          />
          <Text style={styles.sortButtonLabel}>{SORT_LABELS[sort.key]}</Text>
        </Pressable>
        </View>
      </View>
      {(results?.length ?? 0) > 0 && (
        <Button
          label={`この ${results!.length} 件からガチャ`}
          icon="dice-outline"
          variant="secondary"
          onPress={startGacha}
          disabled={bulkAction !== null || !inputSettled}
        />
      )}
          </View>
        }
        ListEmptyComponent={
          isError ? (
            <LoadError onRetry={() => void refetch()} />
          ) : isLoading ? null : (
            <>
          <Text style={styles.empty}>
            {isEmptyCriteria(criteria)
              ? "保存したお店はまだありません。"
              : "条件に合うお店がありません。"}
          </Text>
          <ActiveListEmptyNotice />
        </>
          )
        }
      />

      {bulkAction && (
        <View style={styles.bulkBar}>
          <View style={styles.bulkButton}>
            <Button label="やめる" variant="secondary" onPress={exitBulk} />
          </View>
          <View style={styles.bulkButton}>
            <Button
              label={`${BULK_LABELS[bulkAction].action} (${selectedIds.size})`}
              onPress={confirmBulk}
              disabled={
                selectedIds.size === 0 ||
                bulkMutation.isPending ||
                addToListMutation.isPending ||
                addLabelsMutation.isPending
              }
            />
          </View>
        </View>
      )}

      <ListPickerSheet
        visible={listPickerVisible}
        title={`${selectedIds.size}件をリストに追加`}
        onClose={() => setListPickerVisible(false)}
        onPick={(listId) => addToListMutation.mutate({ listId, ids: [...selectedIds] })}
      />

      {labelSheetVisible && (
        <BulkLabelSheet
          count={selectedIds.size}
          saving={addLabelsMutation.isPending}
          onApply={(labels) => addLabelsMutation.mutate({ ids: [...selectedIds], labels })}
          onClose={() => setLabelSheetVisible(false)}
        />
      )}

      <SortDialog
        visible={sortDialogVisible}
        sort={sort}
        onClose={() => setSortDialogVisible(false)}
        onChange={(next) => void setPreference("searchSort", next)}
      />

      <SearchCriteriaDialog
        visible={dialogVisible}
        initial={detailCriteria}
        onClose={() => setDialogVisible(false)}
        onApply={(applied) => {
          const detail = normalizeCriteria(applied);
          setDetailCriteria(detail);
          setDialogVisible(false);
          changeName(nameInput, { wait: false });
          recordHistory(buildCriteria(detail, nameInput));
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
            <Text style={styles.favoriteCriteria}>
              {describeCriteria(criteria, {
                tags: tags ?? [],
                genres: genreMaster ?? [],
                areas: areaMaster ?? [],
              })}
            </Text>
            <TextInput
              style={styles.favoriteInput}
              value={favoriteNameInput ?? ""}
              onChangeText={setFavoriteNameInput}
              placeholder="例: 金曜のデート候補"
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

/** ヘッダメニューから入るまとめて操作の種類。 */
type BulkAction = "delete" | "archive" | "list" | "label";

const BULK_LABELS: Record<
  BulkAction,
  { icon: React.ComponentProps<typeof Ionicons>["name"]; hint: string; action: string }
> = {
  delete: { icon: "trash-outline", hint: "削除するお店を選択", action: "削除する" },
  archive: { icon: "archive-outline", hint: "アーカイブするお店を選択", action: "アーカイブする" },
  list: { icon: "albums-outline", hint: "リストに追加するお店を選択", action: "リストに追加" },
  label: {
    icon: "pricetags-outline",
    hint: "タグ・エリアを付けるお店を選択",
    action: "付けるものを選ぶ",
  },
};

const DEFAULT_SORT: RestaurantSearchSort = { key: "updatedAt", direction: "desc" };

const SORT_LABELS: Record<RestaurantSearchSortKey, string> = {
  createdAt: "登録日時",
  updatedAt: "更新日時",
  desireLevel: "行きたい度",
  personalRating: "個人的評価",
  budget: "予算",
  lastVisitedAt: "最終訪問日",
};

const SORT_KEYS = Object.keys(SORT_LABELS) as RestaurantSearchSortKey[];

/** 前回の並び順。知らない項目や向きなら既定に戻す (docs/specs/save-and-browse.md B12)。 */
function validSort(sort: RestaurantSearchSort | undefined): RestaurantSearchSort {
  return sort && SORT_KEYS.includes(sort.key) && ["asc", "desc"].includes(sort.direction)
    ? sort
    : DEFAULT_SORT;
}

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
                // 削除ボタンが無いチップは右端までテキストが伸びるので、右paddingを足して
                // 文字がはみ出して見えないようにする。
                style={[styles.stripChipMain, !onDeleteItem && styles.stripChipMainNoDelete]}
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

/** 削除したラベルが条件に残っていても、見えないまま絞り込まず、外せるようにする。 */
const DELETED_LABEL = "削除したラベル";

/** 適用中の詳細条件をチップ化する。タップで個別解除。 */
function buildDetailChips(
  criteria: RestaurantSearchCriteria,
  tags: { id: string; name: string }[],
  genreMaster: { id: string; name: string }[],
  areaMaster: { id: string; name: string }[],
  remove: (patch: Partial<RestaurantSearchCriteria>) => void,
): DetailChip[] {
  const chips: DetailChip[] = [];
  for (const areaId of criteria.areaIds ?? []) {
    const name = areaMaster.find((a) => a.id === areaId)?.name ?? DELETED_LABEL;
    chips.push({
      key: `area-${areaId}`,
      label: name,
      onRemove: () =>
        remove({ areaIds: (criteria.areaIds ?? []).filter((id) => id !== areaId) }),
    });
  }
  for (const genreId of criteria.genreIds ?? []) {
    const name = genreMaster.find((g) => g.id === genreId)?.name ?? DELETED_LABEL;
    chips.push({
      key: `genre-${genreId}`,
      label: name,
      onRemove: () =>
        remove({ genreIds: (criteria.genreIds ?? []).filter((id) => id !== genreId) }),
    });
  }
  for (const tagId of criteria.tagIds ?? []) {
    const name = tags.find((candidate) => candidate.id === tagId)?.name ?? DELETED_LABEL;
    chips.push({
      key: `tag-${tagId}`,
      label: name,
      onRemove: () => remove({ tagIds: (criteria.tagIds ?? []).filter((id) => id !== tagId) }),
    });
  }
  if (criteria.budgetMax !== undefined) {
    const option = BUDGET_FILTER_OPTIONS.find((candidate) => candidate.max === criteria.budgetMax);
    chips.push({
      key: "budget",
      label: option?.label ?? `〜${criteria.budgetMax}円`,
      onRemove: () => remove({ budgetMax: undefined, excludeUnknownBudget: undefined }),
    });
    if (criteria.excludeUnknownBudget) {
      chips.push({
        key: "excludeUnknownBudget",
        label: "予算未設定を除く",
        onRemove: () => remove({ excludeUnknownBudget: undefined }),
      });
    }
  }
  if (criteria.visitedOnly) {
    chips.push({
      key: "visited",
      label: "訪問済みのみ",
      onRemove: () => remove({ visitedOnly: undefined }),
    });
  }
  if (criteria.excludeVisited) {
    chips.push({
      key: "excludeVisited",
      label: "訪問済みを除く",
      onRemove: () => remove({ excludeVisited: undefined }),
    });
  }
  if (criteria.hallOfFameOnly) {
    chips.push({
      key: "hallOfFame",
      label: "殿堂入りのみ",
      onRemove: () => remove({ hallOfFameOnly: undefined }),
    });
  }
  if (criteria.favoriteOnly) {
    chips.push({
      key: "favoriteOnly",
      label: "お気に入りのみ",
      onRemove: () => remove({ favoriteOnly: undefined }),
    });
  }
  for (const { label, minKey, maxKey } of RATING_RANGE_ENTRIES) {
    const min = criteria[minKey];
    const max = criteria[maxKey];
    if (min === undefined && max === undefined) continue;
    chips.push({
      key: minKey,
      label: `${label}${min ?? 0}〜${max ?? 5}`,
      onRemove: () => remove({ [minKey]: undefined, [maxKey]: undefined }),
    });
  }
  return chips;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20, gap: 12 },
    searchRow: { flexDirection: "row", gap: 10, alignItems: "center" },
    searchBox: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: c.surface,
    },
    searchInput: { flex: 1, fontSize: 15, padding: 0, color: c.ink },
    detailButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderWidth: 1,
      borderColor: c.primary,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    detailButtonLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    detailBadge: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: c.danger,
      position: "absolute",
      top: -3,
      right: -3,
    },
    activeChips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    activeChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      backgroundColor: c.primarySoft,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    activeChipLabel: { fontSize: 13, fontWeight: "600", color: c.primaryDark },
    saveFavoriteLink: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
    },
    saveFavoriteLabel: { fontSize: 13, fontWeight: "600", color: c.goldDeep },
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
    stripChipMainNoDelete: { paddingRight: 12 },
    stripChipLabel: { fontSize: 13, fontWeight: "600", color: c.body, flexShrink: 1 },
    stripDeleteButton: { paddingHorizontal: 10, paddingVertical: 8 },
    count: { fontSize: 12, fontWeight: "700", color: c.sub },
    countRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    sortButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    sortButtonLabel: { fontSize: 12, fontWeight: "700", color: c.primaryDark },
    sortBackdrop: {
      flex: 1,
      backgroundColor: c.backdrop,
      alignItems: "center",
      justifyContent: "center",
      padding: 24,
    },
    sortSheet: {
      alignSelf: "stretch",
      backgroundColor: c.surface,
      borderRadius: 16,
      padding: 16,
      gap: 6,
    },
    sortTitle: { fontSize: 16, fontWeight: "800", color: c.ink },
    sortHint: { fontSize: 12, color: c.faint, marginBottom: 4 },
    sortRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    sortRowSelected: { backgroundColor: c.primarySoft },
    sortRowLabel: { fontSize: 14, fontWeight: "600", color: c.body },
    sortRowLabelSelected: { color: c.primaryDark },
    sortDirection: { flexDirection: "row", alignItems: "center", gap: 4 },
    sortDirectionLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 24 },
    headerRight: { flexDirection: "row", alignItems: "center", gap: 12, marginRight: 4 },
    list: { gap: 10, paddingBottom: 24 },
    listHeader: { gap: 12 },
    countTools: { flexDirection: "row", alignItems: "center", gap: 8 },
    clearAll: { justifyContent: "center", paddingHorizontal: 4 },
    clearAllLabel: { fontSize: 13, fontWeight: "700", color: c.sub },
    scopeRow: { flexDirection: "row", gap: 8 },
    scope: {
      minHeight: 36,
      justifyContent: "center",
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    scopeOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    scopeLabel: { fontSize: 13, fontWeight: "700", color: c.sub },
    scopeLabelOn: { color: c.primaryDark },
    bulkHint: { flexDirection: "row", alignItems: "center", gap: 6 },
    bulkHintText: { fontSize: 13, fontWeight: "700", color: c.body },
    bulkBar: {
      flexDirection: "row",
      gap: 10,
      paddingTop: 10,
      paddingBottom: 4,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    bulkButton: { flex: 1 },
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
