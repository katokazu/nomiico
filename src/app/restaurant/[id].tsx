import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { priceRangeLabel } from "@/domain/priceRange";
import { refreshVisitQueries } from "@/state/visitQueries";
import { buildExternalMapUrl } from "@/services/externalMap";
import { Button } from "@/ui/Button";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { RestaurantStatusToggles, type RestaurantStatusKey } from "@/ui/RestaurantStatusToggles";
import { StarRating } from "@/ui/StarRating";
import { ListMembershipChips } from "@/ui/ListMembershipChips";
import { TagChip } from "@/ui/TagChip";
import { useListContext } from "@/ui/useListContext";
import { VisitCard } from "@/ui/VisitCard";

/**
 * 店舗詳細 (docs/specs/home-and-decision-ux.md #店舗詳細)。
 * 全データを見返す画面。行きたい度・個人的評価・殿堂入り/お気に入り/訪問済みは
 * 行った後すぐ直せるようその場で変更でき、それ以外の項目は編集フォームで変える。
 * 訪問履歴は直近数件のみ表示し、全件は訪問履歴画面(restaurant-visits)へ。
 * 主アクション(ここにする/記録)は下部固定バー、管理系(編集/アーカイブ/削除)は
 * 最下部の「管理」セクションとヘッダーの「…」メニューの両方から行える。
 */

/** 店舗詳細に表示する訪問履歴の件数。それ以上は「すべて見る」で全件画面へ。 */
const RECENT_VISITS_LIMIT = 3;

export default function RestaurantDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [menuVisible, setMenuVisible] = useState(false);
  const { lists, isPro } = useListContext();

  const { data: restaurant, isLoading } = useQuery({
    queryKey: ["restaurants", id],
    queryFn: () => localSqliteRepository.restaurants.findById(id),
    enabled: !!id,
  });

  const { data: visits } = useQuery({
    queryKey: ["visits", id],
    queryFn: () => localSqliteRepository.visits.listByRestaurant(id),
    enabled: !!id,
  });

  // 閲覧履歴の記録。表示できた店舗のみ対象で、失敗しても画面表示は妨げない。
  useEffect(() => {
    if (!restaurant) {
      return;
    }
    localSqliteRepository.viewHistory
      .record(restaurant.id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["viewHistory"] }))
      .catch(() => {});
  }, [restaurant?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 訪問記録の件数が変わらない操作(アーカイブ/決定)はこちら。記録タブの
  // 読み込み済みページはそのままでよい。
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["restaurants"] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["viewHistory"] });
  };

  // 評価・状態のワンタップ変更。画面は即座に書き換え、失敗したら取り直す。
  const updateMutation = useMutation({
    mutationFn: (
      patch: Partial<Pick<Restaurant, "desireLevel" | "personalRating" | RestaurantStatusKey>>,
    ) => localSqliteRepository.restaurants.update(id, patch),
    onMutate: (patch) => {
      queryClient.setQueryData<Restaurant | null>(["restaurants", id], (current) =>
        current ? { ...current, ...patch } : current,
      );
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["restaurants", id], updated);
      // 店舗のキャッシュは ["restaurants", ...] に統一している(編集フォームも同じキー)。
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 閲覧履歴の行も殿堂入り/お気に入り/訪問済みのアイコンを表示するため取り直す。
      queryClient.invalidateQueries({ queryKey: ["viewHistory"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants", id] });
      Alert.alert("変更に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  // 所属リストの付け外し(docs/specs/lists.md #作成・編集)。画面は即座に書き換え、失敗したら取り直す。
  const listsMutation = useMutation({
    mutationFn: (listIds: string[]) =>
      localSqliteRepository.lists.setRestaurantLists(id, listIds),
    onMutate: (listIds) => {
      queryClient.setQueryData<Restaurant | null>(["restaurants", id], (current) =>
        current
          ? { ...current, lists: lists.filter((list) => listIds.includes(list.id)) }
          : current,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["lists"] });
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants", id] });
      Alert.alert("変更に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.setArchived(id, !restaurant?.archived),
    onSuccess: invalidate,
    onError: () => {
      Alert.alert("変更に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 店舗削除は訪問記録もカスケードで消えるため、記録タブのページングを取り直す。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      router.back();
    },
    onError: () => {
      Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const decideMutation = useMutation({
    mutationFn: async (current: Restaurant) => {
      const session = await localSqliteRepository.decisions.startSession("gacha", {});
      await localSqliteRepository.decisions.complete(session.id, current.id);
      return session.id;
    },
    onSuccess: (sessionId, current) => {
      invalidate();
      router.push({
        pathname: "/decide/result",
        params: { sessionId, restaurantId: current.id },
      });
    },
  });

  if (isLoading) {
    return <View style={styles.container} />;
  }

  if (!restaurant) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>お店が見つかりませんでした。</Text>
      </View>
    );
  }

  const confirmDelete = () =>
    Alert.alert(
      "お店を削除",
      `「${restaurant.name}」を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
      ],
    );

  const openEdit = () =>
    router.push({ pathname: "/restaurant-form", params: { id: restaurant.id } });

  const meta = [
    ...restaurant.genres.map((g) => g.name),
    ...restaurant.areas.map((a) => a.name),
    restaurant.nearestStation,
    priceRangeLabel(restaurant.priceRange),
  ]
    .filter(Boolean)
    .join(" / ");

  const recentVisits = (visits ?? []).slice(0, RECENT_VISITS_LIMIT);
  const hiddenVisitCount = (visits?.length ?? 0) - recentVisits.length;
  const sceneTags = restaurant.tags.filter((tag) => tag.category === "situation");
  const generalTags = restaurant.tags.filter((tag) => tag.category !== "situation");

  return (
    <View style={styles.screen}>
      {/* ヘッダー右の「…」から編集/アーカイブ/削除に届くようにする(管理セクションと二重導線)。 */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => setMenuVisible(true)} hitSlop={10}>
              <Ionicons name="ellipsis-horizontal" size={22} color={colors.body} />
            </Pressable>
          ),
        }}
      />
      <HeaderMenu
        visible={menuVisible}
        archived={restaurant.archived}
        onClose={() => setMenuVisible(false)}
        onEdit={openEdit}
        onArchive={() => archiveMutation.mutate()}
        onDelete={confirmDelete}
      />

      <ScrollView contentContainerStyle={styles.container}>
        {/* 登録画像(共有元サムネイル or 撮影/ギャラリーの写真)。 */}
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.image} iconSize={48} />

        {/* 基本情報: 店名・住所・連携元URLをまとめて置く。店名タップでGoogleマップへ。 */}
        <View style={styles.header}>
          <Pressable
            style={styles.titleRow}
            onPress={() => Linking.openURL(buildExternalMapUrl(restaurant))}
            hitSlop={4}
          >
            <Text style={styles.title}>{restaurant.name}</Text>
            <Ionicons name="map-outline" size={20} color={colors.primaryDark} style={styles.titleMapIcon} />
          </Pressable>
          {!!meta && <Text style={styles.meta}>{meta}</Text>}
          {!!restaurant.address && (
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={16} color={colors.sub} />
              <Text style={styles.infoText}>{restaurant.address}</Text>
            </View>
          )}
          {[restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])]
            .filter((url): url is string => !!url)
            .map((url) => (
              <Pressable
                key={url}
                style={styles.infoRow}
                onPress={() => Linking.openURL(url)}
                hitSlop={4}
              >
                <Ionicons name="link-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.linkText} numberOfLines={1}>
                  {url}
                </Text>
                <Ionicons name="open-outline" size={14} color={colors.primaryDark} />
              </Pressable>
            ))}

          {/* 行った後の評価・状態はその場で変えられる。それ以外の項目は編集フォームから。 */}
          <View style={styles.ratingRow}>
            <Text style={styles.label}>行きたい度</Text>
            <StarRating
              value={restaurant.desireLevel}
              size={24}
              symbol="walk"
              onChange={(desireLevel) => updateMutation.mutate({ desireLevel })}
            />
          </View>
          <View style={styles.ratingRow}>
            <Text style={styles.label}>
              個人的評価 <Text style={styles.labelHint}>同じ星をタップで解除</Text>
            </Text>
            <StarRating
              value={restaurant.personalRating}
              size={24}
              allowClear
              onChange={(personalRating) => updateMutation.mutate({ personalRating })}
            />
          </View>
          <View style={styles.toggles}>
            <RestaurantStatusToggles
              value={restaurant}
              onToggle={(key) => updateMutation.mutate({ [key]: !restaurant[key] })}
            />
          </View>
        </View>

        {!!restaurant.memo && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>メモ</Text>
            <View style={styles.memoBox}>
              <Text style={styles.memoText}>{restaurant.memo}</Text>
            </View>
          </View>
        )}

        {/* シーン/タグは付加情報なので基本情報・評価より後ろに置く。 */}
        {sceneTags.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>シーン</Text>
            <View style={styles.tagRow}>
              {sceneTags.map((tag) => (
                <TagChip key={tag.id} tag={tag} size="sm" />
              ))}
            </View>
          </View>
        )}

        {generalTags.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>タグ</Text>
            <View style={styles.tagRow}>
              {generalTags.map((tag) => (
                <TagChip key={tag.id} tag={tag} size="sm" />
              ))}
            </View>
          </View>
        )}

        {/* リストは「文脈」。作ってあるとき(Pro)か、どこかに入っているときだけ出す。 */}
        {((isPro && lists.length > 0) || restaurant.lists.length > 0) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>リスト</Text>
            <ListMembershipChips
              lists={lists}
              selectedIds={restaurant.lists.map((list) => list.id)}
              editable={isPro}
              onToggle={(listId) => {
                const current = restaurant.lists.map((list) => list.id);
                listsMutation.mutate(
                  current.includes(listId)
                    ? current.filter((existing) => existing !== listId)
                    : [...current, listId],
                );
              }}
            />
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>訪問履歴</Text>
          {recentVisits.length === 0 ? (
            <Text style={styles.body}>まだ訪問記録はありません。</Text>
          ) : (
            recentVisits.map((visit) => (
              <VisitCard
                key={visit.id}
                visit={visit}
                onPress={() =>
                  router.push({ pathname: "/visit-form" as never, params: { visitId: visit.id } })
                }
              />
            ))
          )}
          {hiddenVisitCount > 0 && (
            <Pressable
              style={styles.moreLink}
              hitSlop={4}
              onPress={() =>
                router.push({
                  pathname: "/restaurant-visits" as never,
                  params: { restaurantId: restaurant.id },
                })
              }
            >
              <Text style={styles.moreLinkText}>すべて見る（{visits!.length}件）</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.primaryDark} />
            </Pressable>
          )}
        </View>

        {/* 管理系アクション。タグと誤認しないよう、行ボタンのリストとして最下部に置く。 */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>管理</Text>
          <View style={styles.manageList}>
            <ManageRow icon="create-outline" label="お店の情報を編集" onPress={openEdit} />
            <ManageRow
              icon={restaurant.archived ? "arrow-undo-outline" : "archive-outline"}
              label={restaurant.archived ? "アーカイブから戻す" : "アーカイブする"}
              onPress={() => archiveMutation.mutate()}
              disabled={archiveMutation.isPending}
            />
            <ManageRow
              icon="trash-outline"
              label="このお店を削除"
              color={colors.danger}
              onPress={confirmDelete}
              disabled={deleteMutation.isPending}
              last
            />
          </View>
        </View>
      </ScrollView>

      {/* 主アクションの下部固定バー。スクロール位置に関わらず常に押せる。 */}
      <View style={styles.bottomBar}>
        <View style={styles.bottomButton}>
          <Button
            label="行った記録"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/visit-form" as never,
                params: { restaurantId: restaurant.id },
              })
            }
          />
        </View>
        <View style={styles.bottomButton}>
          <Button
            label="ここにする"
            onPress={() => decideMutation.mutate(restaurant)}
            disabled={decideMutation.isPending}
          />
        </View>
      </View>
    </View>
  );
}

/** ヘッダー「…」のドロップダウンメニュー。管理セクションと同じ操作を上からも届かせる。 */
function HeaderMenu({
  visible,
  archived,
  onClose,
  onEdit,
  onArchive,
  onDelete,
}: {
  visible: boolean;
  archived: boolean;
  onClose: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const item = (
    icon: React.ComponentProps<typeof Ionicons>["name"],
    label: string,
    onPress: () => void,
    color = colors.body,
  ) => (
    <Pressable
      style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
      onPress={() => {
        onClose();
        onPress();
      }}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.menuItemLabel, { color }]}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.menuBackdrop} onPress={onClose}>
        <View style={styles.menu}>
          {item("create-outline", "お店の情報を編集", onEdit)}
          {item(
            archived ? "arrow-undo-outline" : "archive-outline",
            archived ? "アーカイブから戻す" : "アーカイブする",
            onArchive,
          )}
          {item("trash-outline", "このお店を削除", onDelete, colors.danger)}
        </View>
      </Pressable>
    </Modal>
  );
}

/** 管理セクションの行ボタン。アイコン+ラベル+シェブロンでタップ可能な操作だと分かる形にする。 */
function ManageRow({
  icon,
  label,
  color = colors.body,
  onPress,
  disabled = false,
  last = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  color?: string;
  onPress: () => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.manageRow,
        !last && styles.manageRowBorder,
        pressed && styles.manageRowPressed,
        disabled && styles.manageRowDisabled,
      ]}
      onPress={onPress}
      disabled={disabled}
    >
      <Ionicons name={icon} size={20} color={color} />
      <Text style={[styles.manageLabel, { color }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.faint} />
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface },
    container: { padding: 20, gap: 20, paddingBottom: 24 },
    empty: { flex: 1, padding: 20, justifyContent: "center" },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center" },
    image: { width: "100%", height: 200, borderRadius: 16, backgroundColor: c.surfaceAlt },
    header: { gap: 8 },
    titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    title: { fontSize: 26, fontWeight: "800", flexShrink: 1, color: c.ink },
    titleMapIcon: { marginTop: 4 },
    meta: { fontSize: 14, color: c.sub },
    infoRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    infoText: { fontSize: 14, color: c.body, flexShrink: 1 },
    linkText: { fontSize: 14, color: c.primaryDark, flexShrink: 1 },
    tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    ratingRow: { gap: 6, marginTop: 8 },
    label: { fontSize: 13, color: c.sub, fontWeight: "700" },
    labelHint: { fontSize: 12, color: c.faint, fontWeight: "400" },
    toggles: { marginTop: 12 },
    section: { gap: 10 },
    sectionTitle: { fontSize: 18, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, color: c.body, lineHeight: 21 },
    memoBox: { backgroundColor: c.surfaceAlt, borderRadius: 12, padding: 14 },
    memoText: { fontSize: 14, color: c.body, lineHeight: 20 },
    moreLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingVertical: 6,
    },
    moreLinkText: { fontSize: 14, fontWeight: "600", color: c.primaryDark },
    manageList: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.surface,
      overflow: "hidden",
    },
    manageRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    manageRowBorder: { borderBottomWidth: 1, borderBottomColor: c.surfaceAlt },
    manageRowPressed: { backgroundColor: c.surfaceAlt },
    manageRowDisabled: { opacity: 0.5 },
    manageLabel: { flex: 1, fontSize: 15, fontWeight: "600" },
    menuBackdrop: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.2)",
      alignItems: "flex-end",
      paddingTop: 56,
      paddingRight: 12,
    },
    menu: {
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingVertical: 4,
      minWidth: 220,
      shadowColor: "#000000",
      shadowOpacity: 0.15,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 6,
    },
    menuItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    menuItemPressed: { backgroundColor: c.surfaceAlt },
    menuItemLabel: { fontSize: 15, fontWeight: "600" },
    bottomBar: {
      flexDirection: "row",
      gap: 10,
      padding: 16,
      paddingBottom: 20,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.surface,
    },
    bottomButton: { flex: 1 },
  }),
);
