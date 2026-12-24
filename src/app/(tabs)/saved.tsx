import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItem } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { NORMAL_PIN_ID } from "@/domain/pins";
import { usePinTypes } from "@/state/pins";
import { useListFields, usePreferences } from "@/state/usePreferences";
import { CriteriaChip } from "@/ui/CriteriaFields";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { ActiveListEmptyNotice, ListSwitcherChip } from "@/ui/ListSwitcher";
import { Button } from "@/ui/Button";
import { Skeleton } from "@/ui/Skeleton";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";
import { LoadError } from "@/ui/LoadError";
import { pinColor, pinIcon } from "@/ui/pinColors";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { RestaurantRegistrationActions } from "@/ui/RestaurantRegistrationActions";
import { colors, radii, themedStyles } from "@/ui/theme";
import { useKeepListPosition } from "@/ui/useKeepListPosition";
import { useListContext } from "@/ui/useListContext";
import { hasPin, useRestaurantRowActions } from "@/ui/useRestaurantRowActions";
import { ViewModeSwitch } from "@/ui/ViewModeSwitch";

/**
 * 保存タブ (docs/specs/home-and-decision-ux.md #保存タブ)。
 * 登録の入口、店名が決まる前の「あとで整理」、保存した店の一覧とピン留めの一覧を置く。
 * アーカイブと未整理のお店は使う頻度が低いので、ヘッダーの「…」に入れる。
 */
export default function SavedScreen() {
  const navigation = useNavigation();
  const [pinnedOnly, setPinnedOnly] = useState(false);
  // 空なら、すべての種類のピンを見せる。複数選ぶと、どれかが付いた店を出す (PIN03)。
  const [selectedPins, setSelectedPins] = useState<string[]>([]);
  const pinTypes = usePinTypes();
  const { activeList } = useListContext();
  const viewMode = usePreferences()?.viewMode;
  const listFields = useListFields();
  const rowActions = useRestaurantRowActions();
  const listRef = useRef<FlatList<Restaurant>>(null);
  const keepPosition = useKeepListPosition(listRef, viewMode);
  useScrollToTopOnTabPress((animated) =>
    listRef.current?.scrollToOffset({ offset: 0, animated }),
  );

  // 訪問済みも一覧に残す(list()の既定は未訪問のみのため明示)。アーカイブのみ除外。
  const saved = useQuery({
    queryKey: ["restaurants", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });
  // 種類を消した直後に、見えない選択で絞ったままにしない。
  const pinIds = selectedPins.filter(
    (id) => id === NORMAL_PIN_ID || pinTypes?.some((type) => type.id === id),
  );
  const pinned = useQuery({
    queryKey: ["restaurants", "pinned", pinIds],
    queryFn: () =>
      localSqliteRepository.restaurants.listPinned(pinIds.length > 0 ? pinIds : undefined),
    enabled: pinnedOnly,
  });
  const { data: pinCounts } = useQuery({
    queryKey: ["restaurants", "pinCounts"],
    queryFn: () => localSqliteRepository.restaurants.countPinned(),
  });
  const { data: draftCount = 0 } = useQuery({
    queryKey: ["drafts", "count"],
    queryFn: () => localSqliteRepository.drafts.count(),
  });

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRight}>
          <ListSwitcherChip />
          <HeaderMenuButton
            items={[
              {
                icon: "construct-outline",
                label: "未整理のお店",
                onPress: () => router.push("/unorganized" as never),
              },
              {
                icon: "archive-outline",
                label: "アーカイブしたお店",
                onPress: () => router.push("/archived" as never),
              },
            ]}
          />
        </View>
      ),
    });
  }, [navigation]);

  // 外した直後は取り直しを待たずに行と件数を消す。
  const pinnedRestaurants = (pinned.data ?? []).filter((restaurant) =>
    pinIds.length > 0
      ? pinIds.some((id) => hasPin(restaurant, id))
      : restaurant.pinnedAt || restaurant.pins?.length,
  );
  const query = pinnedOnly ? pinned : saved;
  const restaurants = pinnedOnly ? pinnedRestaurants : (saved.data ?? []);

  // renderItemの参照を固定する。毎レンダーで作り直すとRestaurantListRowのReact.memoが
  // 素通りしてしまう。
  const renderItem = useCallback<ListRenderItem<Restaurant>>(
    ({ item }) => <RestaurantListRow restaurant={item} viewMode={viewMode} fields={listFields} actions={rowActions} />,
    [rowActions, viewMode, listFields],
  );

  return (
    <FlatList
      ref={listRef}
      {...keepPosition}
      data={restaurants}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      initialNumToRender={12}
      maxToRenderPerBatch={12}
      windowSize={7}
      renderItem={renderItem}
      ListHeaderComponent={
        <View style={styles.header}>
          <RestaurantRegistrationActions title="お店を登録" />
          {draftCount > 0 && (
            <Pressable
              style={({ pressed }) => [styles.drafts, pressed && { opacity: 0.7 }]}
              onPress={() => router.push("/drafts" as never)}
              accessibilityRole="button"
            >
              <Ionicons name="file-tray-outline" size={19} color={colors.goldDeep} />
              <Text style={styles.draftsLabel}>あとで整理　{draftCount}件</Text>
              <Ionicons name="chevron-forward" size={17} color={colors.goldDeep} />
            </Pressable>
          )}
          <View style={styles.controls}>
            <View style={styles.segments} accessibilityRole="tablist">
              <Segment
                label="通常"
                selected={!pinnedOnly}
                onPress={() => setPinnedOnly(false)}
              />
              <Segment
                icon="pin"
                label={`すべてのピン ${pinCounts?.all ?? 0}`}
                selected={pinnedOnly}
                onPress={() => setPinnedOnly(true)}
              />
            </View>
            <ViewModeSwitch />
          </View>
          {pinnedOnly && (pinTypes?.length ?? 0) > 0 && (
            <View style={styles.pins}>
              {[undefined, ...pinTypes!].map((type) => {
                const id = type?.id ?? NORMAL_PIN_ID;
                const selected = pinIds.includes(id);
                return (
                  <CriteriaChip
                    key={id}
                    label={`${type?.name ?? "通常ピン"} ${pinCounts?.byPinId[id] ?? 0}`}
                    icon={<Ionicons name={pinIcon(type)} size={14} color={pinColor(type?.color)} />}
                    selected={selected}
                    onPress={() =>
                      setSelectedPins(
                        selected ? pinIds.filter((other) => other !== id) : [...pinIds, id],
                      )
                    }
                  />
                );
              })}
            </View>
          )}
        </View>
      }
      ListEmptyComponent={
        query.isError ? (
          <LoadError onRetry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <Skeleton kind="row" />
        ) : pinnedOnly ? (
          <View style={styles.emptyBox}>
            <Text style={styles.empty}>
              {pinIds.length > 0
                ? "選んだ種類のピンが付いたお店はありません。"
                : activeList
                  ? `ピン留めしたお店は「${activeList.name}」のリストにはありません。ほかのリストのピンは「すべて」に切り替えると見られます。`
                  : "ピン留めしたお店はありません。一覧でお店のピンを押すとここに並びます。長押しすると種類や期限を選べます。"}
            </Text>
            <Button
              label={pinIds.length > 0 ? "すべてのピンを見る" : "一覧でピンを付ける"}
              variant="secondary"
              onPress={() => (pinIds.length > 0 ? setSelectedPins([]) : setPinnedOnly(false))}
            />
          </View>
        ) : activeList ? (
          <ActiveListEmptyNotice />
        ) : (
          <Text style={styles.empty}>
            保存したお店はまだありません。上の「とりあえず保存」なら、メモや画像だけで残せます。
          </Text>
        )
      }
    />
  );
}

function Segment({
  icon,
  label,
  selected,
  onPress,
}: {
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.segment, selected && styles.segmentOn]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
    >
      {icon && (
        <Ionicons name={icon} size={14} color={selected ? colors.primaryDark : colors.sub} />
      )}
      <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    headerRight: { flexDirection: "row", alignItems: "center", gap: 12, marginRight: 4 },
    list: { padding: 20, gap: 10 },
    header: { gap: 14, marginBottom: 4 },
    drafts: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: radii.sm,
      backgroundColor: c.goldSoft,
    },
    draftsLabel: { flex: 1, fontSize: 14, fontWeight: "700", color: c.goldDeep },
    controls: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
    },
    pins: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    segments: { flexDirection: "row", gap: 6 },
    segment: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 48,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    segmentOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    segmentLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    segmentLabelOn: { color: c.primaryDark },
    emptyBox: { gap: 16 },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 32, lineHeight: 21 },
  }),
);
