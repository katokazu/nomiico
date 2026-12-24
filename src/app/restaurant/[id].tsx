import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { BusinessStatus, Restaurant } from "@/domain/models";
import { dialablePhone } from "@/domain/phone";
import { visitCountLabel } from "@/domain/restaurantDisplay";
import { urlTitle } from "@/domain/urlLabels";
import { priceRangeLabel } from "@/domain/priceRange";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { completeDecision, refreshDecisionQueries } from "@/state/decisionQueries";
import { usePinSheetStore } from "@/state/pins";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { BUSINESS_STATUS_LABELS, BusinessStatusLabel } from "@/ui/BusinessStatusLabel";
import { formatDate, sinceLastVisitLabel } from "@/ui/dateLabels";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { MemoText } from "@/ui/MemoText";
import { Skeleton } from "@/ui/Skeleton";
import { LoadError } from "@/ui/LoadError";
import { copyText, openDialer, openLink, openRestaurantMap } from "@/ui/openLink";
import { PinBadges } from "@/ui/PinBadges";
import { RestaurantPhotos } from "@/ui/RestaurantPhotos";
import { PinButton } from "@/ui/RestaurantListRow";
import { RestaurantShareSheet } from "@/ui/RestaurantShareSheet";
import { describeLink } from "@/ui/serviceLinks";
import { showArchivedToast } from "@/ui/archiveToast";
import { useDiscardGuard } from "@/ui/useDiscardGuard";
import { useRestaurantRowActions } from "@/ui/useRestaurantRowActions";
import { RestaurantStatusToggles, type RestaurantStatusKey } from "@/ui/RestaurantStatusToggles";
import { StarRating } from "@/ui/StarRating";
import { ListMembershipChips } from "@/ui/ListMembershipChips";
import { TagChip } from "@/ui/TagChip";
import { showToast } from "@/ui/Toast";
import { useListContext } from "@/ui/useListContext";
import { useTrash } from "@/ui/useTrash";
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
  const [sharing, setSharing] = useState(false);
  // 店舗メモの編集中の文。null なら表示だけ。
  const [memoDraft, setMemoDraft] = useState<string | null>(null);
  const [brokenImageUri, setBrokenImageUri] = useState<string>();
  const rowActions = useRestaurantRowActions();
  const { fixedLists: lists, isPro } = useListContext();

  const { data: restaurant, isLoading, isError, refetch } = useQuery({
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
      patch: Partial<
        Pick<Restaurant, "desireLevel" | "personalRating" | "businessStatus" | RestaurantStatusKey>
      >,
    ) => localSqliteRepository.restaurants.update(id, patch),
    onMutate: (patch) => {
      void queryClient.cancelQueries({ queryKey: ["restaurants"] });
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
    onError: (_error, patch) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants", id] });
      showToast("変更を保存できませんでした", [
        { label: "再試行", onPress: () => updateMutation.mutate(patch) },
      ]);
    },
  });

  // 所属リストの付け外し(docs/specs/lists.md #作成・編集)。画面は即座に書き換え、失敗したら取り直す。
  const listsMutation = useMutation({
    mutationFn: (listIds: string[]) =>
      localSqliteRepository.lists.setRestaurantLists(id, listIds),
    onMutate: (listIds) => {
      void queryClient.cancelQueries({ queryKey: ["restaurants"] });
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

  // 店舗メモだけをその場で直す(C3)。訪問ごとのメモは変えない。
  const memoMutation = useSingleMutation<Restaurant, string>({
    mutationFn: (memo) =>
      localSqliteRepository.restaurants.update(id, { memo: memo.trim() || undefined }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["restaurants", id], updated);
      refreshRestaurantQueries(queryClient);
      setMemoDraft(null);
    },
    onError: () =>
      Alert.alert("保存に失敗しました", "入力した内容は残っています。もう一度お試しください。"),
  });
  useDiscardGuard({
    dirty: memoDraft !== null && memoDraft !== (restaurant?.memo ?? ""),
    message: "保存していないメモがあります。",
  });

  const archiveMutation = useSingleMutation<boolean>({
    mutationFn: async () => {
      const archived = !restaurant?.archived;
      await localSqliteRepository.restaurants.setArchived(id, archived);
      return archived;
    },
    onSuccess: (archived) => {
      invalidate();
      if (archived) showArchivedToast(queryClient, [id]);
      else showToast("アーカイブから戻しました");
    },
    onError: () => {
      Alert.alert("変更に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const trash = useTrash();

  const decideMutation = useSingleMutation<string, Restaurant>({
    mutationFn: async (current) => {
      // この店だけのセッションにする。あとで代わりを探すときに、選んでいない母集団を使わないため。
      const session = await localSqliteRepository.decisions.startSession(
        "gacha",
        {},
        { restaurantIds: [current.id], origin: "detail" },
      );
      return completeDecision(session.id, current.id);
    },
    onSuccess: (sessionId, current) => {
      invalidate();
      refreshDecisionQueries(queryClient);
      router.push({
        pathname: "/decide/result",
        params: { sessionId, restaurantId: current.id },
      });
    },
    onError: () => {
      Alert.alert("決定できませんでした", "しばらくしてからもう一度お試しください。");
    },
  });

  if (isLoading) {
    return <Skeleton kind="detail" />;
  }

  if (isError && !restaurant) {
    return <LoadError onRetry={() => void refetch()} />;
  }

  if (!restaurant) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>
          お店が見つかりませんでした。削除したお店は、ゴミ箱から戻せることがあります。
        </Text>
        <Button
          label="ゴミ箱を見る"
          variant="secondary"
          onPress={() => router.push("/trash" as never)}
        />
      </View>
    );
  }

  const confirmDelete = () =>
    void trash.confirm({
      kind: "restaurants",
      ids: [id],
      name: restaurant.name,
      onDone: () => router.back(),
    }    );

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

  const statusLabel = restaurant.businessStatus && BUSINESS_STATUS_LABELS[restaurant.businessStatus];
  const setBusinessStatus = (businessStatus: BusinessStatus | undefined) =>
    updateMutation.mutate({ businessStatus });
  const chooseBusinessStatus = () => {
    if (restaurant.businessStatus) {
      Alert.alert(`${statusLabel}を解除しますか？`, "解除すると、また候補や通知に出るようになります。", [
        { text: "キャンセル", style: "cancel" },
        { text: "営業再開にする", onPress: () => setBusinessStatus(undefined) },
      ]);
      return;
    }
    Alert.alert(
      "閉業・休業にする",
      "候補・通知・ウィジェットに出なくなります。検索と記録には残ります。",
      [
        { text: "キャンセル", style: "cancel" },
        { text: "休業中", onPress: () => setBusinessStatus("suspended") },
        { text: "閉業", onPress: () => setBusinessStatus("closed") },
      ],
    );
  };
  const openMerge = () => router.push(`/merge-restaurant?id=${restaurant.id}` as never);
  const dial = dialablePhone(restaurant.phone);
  const lastVisitMemo = visits?.[0]?.memo ? visits[0] : undefined;

  const recentVisits = (visits ?? []).slice(0, RECENT_VISITS_LIMIT);
  const hiddenVisitCount = (visits?.length ?? 0) - recentVisits.length;
  const sceneTags = restaurant.tags.filter((tag) => tag.category === "situation");
  const generalTags = restaurant.tags.filter((tag) => tag.category !== "situation");

  return (
    <KeyboardAvoidingScreen style={styles.screen}>
      {/* ヘッダー右の「…」から管理セクションと同じ操作に届くようにする(二重導線)。 */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerActions}>
              <PinButton restaurant={restaurant} actions={rowActions} />
              <HeaderIcon
                icon="share-social-outline"
                color={colors.body}
                label="このお店を共有"
                onPress={() => setSharing(true)}
              />
              <HeaderMenuButton
                items={[
                  { icon: "create-outline", label: "お店の情報を編集", onPress: openEdit },
                  {
                    icon: "pin-outline",
                    label: "ピンを選ぶ",
                    onPress: () => usePinSheetStore.getState().open(restaurant.id),
                  },
                  {
                    icon: "copy-outline",
                    label: "店名をコピー",
                    onPress: () => void copyText("店名", restaurant.name),
                  },
                  ...(restaurant.address
                    ? [
                        {
                          icon: "copy-outline" as const,
                          label: "住所をコピー",
                          onPress: () => void copyText("住所", restaurant.address!),
                        },
                      ]
                    : []),
                  {
                    icon: "storefront-outline",
                    label: statusLabel ? `${statusLabel}を解除` : "閉業・休業にする",
                    onPress: chooseBusinessStatus,
                  },
                  { icon: "git-merge-outline", label: "ほかのお店とまとめる", onPress: openMerge },
                  {
                    icon: restaurant.archived ? "arrow-undo-outline" : "archive-outline",
                    label: restaurant.archived ? "アーカイブから戻す" : "アーカイブする",
                    onPress: () => archiveMutation.mutate(),
                  },
                  {
                    icon: "trash-outline",
                    label: "このお店を削除",
                    color: colors.danger,
                    onPress: confirmDelete,
                  },
                ]}
              />
            </View>
          ),
        }}
      />
      {sharing && (
        <RestaurantShareSheet
          context="restaurant"
          restaurants={[restaurant]}
          onClose={() => setSharing(false)}
        />
      )}

      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {/* 登録画像(共有元サムネイル or 撮影/ギャラリーの写真)。 */}
        <RestaurantPhotos
          restaurant={restaurant}
          onError={() => setBrokenImageUri(restaurant.thumbnailUrl)}
        />
        {!!restaurant.thumbnailUrl && brokenImageUri === restaurant.thumbnailUrl && (
          <Pressable style={styles.moreLink} onPress={openEdit} accessibilityRole="button">
            <Text style={styles.moreLinkText}>画像を差し替える</Text>
          </Pressable>
        )}

        {/* 基本情報: 店名・住所・連携元URLをまとめて置く。店名タップでGoogleマップへ。 */}
        <View style={styles.header}>
          <Pressable
            style={styles.titleRow}
            onPress={() => openRestaurantMap(restaurant)}
            onLongPress={() => void copyText("店名", restaurant.name)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityHint="地図を開きます。長押しで店名をコピーします"
          >
            <Text style={styles.title}>
              {restaurant.emoji ? `${restaurant.emoji} ` : ""}
              {restaurant.name}
            </Text>
            <Ionicons name="map-outline" size={20} color={colors.primaryDark} style={styles.titleMapIcon} />
          </Pressable>
          {!!restaurant.nickname && <Text style={styles.meta}>愛称: {restaurant.nickname}</Text>}
          <PinBadges restaurant={restaurant} />
          {restaurant.businessStatus && (
            <View style={styles.statusRow}>
              <BusinessStatusLabel status={restaurant.businessStatus} />
              <Text style={styles.meta}>候補・通知には出ません</Text>
            </View>
          )}
          {!!meta && <Text style={styles.meta}>{meta}</Text>}
          {!!restaurant.address && (
            <Pressable
              style={styles.infoRow}
              onLongPress={() => void copyText("住所", restaurant.address!)}
              accessibilityHint="長押しで住所をコピーします"
            >
              <Ionicons name="location-outline" size={16} color={colors.sub} />
              <Text style={styles.infoText}>{restaurant.address}</Text>
            </Pressable>
          )}
          {!!restaurant.phone && (
            <Pressable
              style={styles.infoRow}
              onPress={
                dial ? () => openDialer(dial, restaurant.phone!) : undefined
              }
              onLongPress={() => void copyText("電話番号", restaurant.phone!)}
              hitSlop={4}
              accessibilityRole={dial ? "button" : "text"}
              accessibilityLabel={
                dial ? `${restaurant.phone}に電話する` : `電話番号 ${restaurant.phone}`
              }
              accessibilityHint="長押しで電話番号をコピーします"
            >
              <Ionicons
                name="call-outline"
                size={16}
                color={dial ? colors.primaryDark : colors.sub}
              />
              <Text style={dial ? styles.linkText : styles.infoText}>{restaurant.phone}</Text>
            </Pressable>
          )}
          {[restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])]
            .filter((url): url is string => !!url)
            .map((url) => {
              const link = describeLink(url);
              return (
                <Pressable
                  key={url}
                  style={styles.infoRow}
                  onPress={() => openLink(url)}
                  onLongPress={() => void copyText("URL", url)}
                  hitSlop={4}
                  accessibilityRole="link"
                  accessibilityHint="長押しでURLをコピーします"
                >
                  <Ionicons name={link.icon} size={16} color={colors.primaryDark} />
                  <Text style={styles.linkText} numberOfLines={1}>
                    {[urlTitle(url, restaurant.urlLabels) ?? link.service, link.host]
                      .filter(Boolean)
                      .join("・")}
                  </Text>
                  <Ionicons name="open-outline" size={14} color={colors.primaryDark} />
                </Pressable>
              );
            })}
          <Text style={styles.dates}>
            {[
              `${formatDate(restaurant.createdAt)} に保存`,
              visitCountLabel(restaurant.visitCount),
              sinceLastVisitLabel(restaurant.lastVisitedAt),
            ]
              .filter(Boolean)
              .join("　")}
          </Text>

          {/* 行った後の評価・状態はその場で変えられる。それ以外の項目は編集フォームから。 */}
          <View style={styles.ratingRow}>
            <Text style={styles.label}>行きたい度 {restaurant.desireLevel}</Text>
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

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>メモ</Text>
            {memoDraft === null && (
              <Pressable
                onPress={() => setMemoDraft(restaurant.memo ?? "")}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={styles.moreLinkText}>
                  {restaurant.memo ? "メモを編集" : "メモを書く"}
                </Text>
              </Pressable>
            )}
          </View>
          {memoDraft !== null ? (
            <>
              <TextInput
                style={styles.memoInput}
                value={memoDraft}
                onChangeText={setMemoDraft}
                placeholder="おすすめメニュー、誰に教えてもらったかなど"
                placeholderTextColor={colors.faint}
                accessibilityLabel="店舗メモ"
                multiline
                autoFocus
              />
              <View style={styles.memoActions}>
                <View style={styles.bottomButton}>
                  <Button
                    label="キャンセル"
                    variant="secondary"
                    onPress={() => setMemoDraft(null)}
                    disabled={memoMutation.isPending}
                  />
                </View>
                <View style={styles.bottomButton}>
                  <Button
                    label="保存"
                    onPress={() => memoMutation.mutate(memoDraft)}
                    disabled={memoMutation.isPending}
                  />
                </View>
              </View>
            </>
          ) : (
            !!restaurant.memo && (
              <View style={styles.memoBox}>
                <MemoText style={styles.memoText} text={restaurant.memo} />
              </View>
            )
          )}
          {lastVisitMemo && (
            <View style={styles.lastVisit}>
              <Text style={styles.label}>
                前回の訪問メモ（{formatDate(lastVisitMemo.visitedAt)}）
              </Text>
              <MemoText style={styles.memoText} text={lastVisitMemo.memo!} />
            </View>
          )}
        </View>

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
            <Text style={styles.body}>まだ訪問記録はありません。下の「行った記録」から残せます。</Text>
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
              accessibilityRole="button"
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
              icon="storefront-outline"
              label={statusLabel ? `${statusLabel}を解除` : "閉業・休業にする"}
              onPress={chooseBusinessStatus}
              disabled={updateMutation.isPending}
            />
            <ManageRow
              icon="git-merge-outline"
              label="ほかのお店とまとめる"
              onPress={openMerge}
            />
            <ManageRow
              icon="trash-outline"
              label="このお店を削除"
              color={colors.danger}
              onPress={confirmDelete}
              disabled={trash.isPending}
              last
            />
          </View>
        </View>
      </ScrollView>

      {/* 主アクションの下部固定バー。スクロール位置に関わらず常に押せる。 */}
      {/* メモの編集中は、キーボードの上の狭い場所を「保存・キャンセル」に譲る。 */}
      {memoDraft === null && (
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
      )}
    </KeyboardAvoidingScreen>
  );
}

function HeaderIcon({
  icon,
  color,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  color: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={22} color={color} />
    </Pressable>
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
    empty: { flex: 1, padding: 20, justifyContent: "center", gap: 16 },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center" },
    headerActions: { flexDirection: "row", alignItems: "center", gap: 18 },
    header: { gap: 8 },
    statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    dates: { fontSize: 13, color: c.sub },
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
    sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    memoInput: {
      minHeight: 110,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.surface,
      padding: 14,
      fontSize: 15,
      lineHeight: 22,
      color: c.ink,
      textAlignVertical: "top",
    },
    memoActions: { flexDirection: "row", gap: 10 },
    lastVisit: { gap: 4, paddingLeft: 12, borderLeftWidth: 3, borderLeftColor: c.primaryBorder },
    sectionTitle: { fontSize: 18, fontWeight: "800", color: c.ink },
    body: { fontSize: 14, color: c.body, lineHeight: 21 },
    memoBox: { backgroundColor: c.surfaceAlt, borderRadius: 12, padding: 14 },
    memoText: { fontSize: 14, color: c.body, lineHeight: 20 },
    moreLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      minHeight: 48,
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
