import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItem } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { usePreferences } from "@/state/usePreferences";
import { HeaderMenuButton } from "@/ui/HeaderMenuButton";
import { ActiveListEmptyNotice, ListSwitcherChip } from "@/ui/ListSwitcher";
import { LoadError } from "@/ui/LoadError";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { RestaurantRegistrationActions } from "@/ui/RestaurantRegistrationActions";
import { colors, radii, themedStyles } from "@/ui/theme";
import { useKeepListPosition } from "@/ui/useKeepListPosition";
import { useListContext } from "@/ui/useListContext";
import { useRestaurantRowActions } from "@/ui/useRestaurantRowActions";
import { ViewModeSwitch } from "@/ui/ViewModeSwitch";

/**
 * 保存タブ (docs/specs/home-and-decision-ux.md #保存タブ)。
 * 登録の入口、店名が決まる前の「あとで整理」、保存した店の一覧とピン留めの一覧を置く。
 * アーカイブと未整理のお店は使う頻度が低いので、ヘッダーの「…」に入れる。
 */
export default function SavedScreen() {
  const navigation = useNavigation();
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const { activeList } = useListContext();
  const viewMode = usePreferences()?.viewMode;
  const rowActions = useRestaurantRowActions();
  const listRef = useRef<FlatList<Restaurant>>(null);
  const keepPosition = useKeepListPosition(listRef, viewMode);

  // 訪問済みも一覧に残す(list()の既定は未訪問のみのため明示)。アーカイブのみ除外。
  const saved = useQuery({
    queryKey: ["restaurants", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });
  const pinned = useQuery({
    queryKey: ["restaurants", "pinned"],
    queryFn: () => localSqliteRepository.restaurants.listPinned(),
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
  const pinnedRestaurants = (pinned.data ?? []).filter((restaurant) => restaurant.pinnedAt);
  const query = pinnedOnly ? pinned : saved;
  const restaurants = pinnedOnly ? pinnedRestaurants : (saved.data ?? []);

  // renderItemの参照を固定する。毎レンダーで作り直すとRestaurantListRowのReact.memoが
  // 素通りしてしまう。
  const renderItem = useCallback<ListRenderItem<Restaurant>>(
    ({ item }) => <RestaurantListRow restaurant={item} viewMode={viewMode} actions={rowActions} />,
    [rowActions, viewMode],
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
                label={`ピン留め ${pinnedRestaurants.length}`}
                selected={pinnedOnly}
                onPress={() => setPinnedOnly(true)}
              />
            </View>
            <ViewModeSwitch />
          </View>
        </View>
      }
      ListEmptyComponent={
        query.isError ? (
          <LoadError onRetry={() => void query.refetch()} />
        ) : query.isLoading ? null : pinnedOnly ? (
          <Text style={styles.empty}>
            {activeList
              ? `ピン留めしたお店は「${activeList.name}」のリストにはありません。ほかのリストのピンは「すべて」に切り替えると見られます。`
              : "ピン留めしたお店はありません。お店のピンをタップするとここに表示されます。"}
          </Text>
        ) : (
          <>
            <Text style={styles.empty}>保存したお店はまだありません。</Text>
            <ActiveListEmptyNotice />
          </>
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
    segments: { flexDirection: "row", gap: 6 },
    segment: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      minHeight: 40,
      paddingHorizontal: 14,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    segmentOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    segmentLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    segmentLabelOn: { color: c.primaryDark },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 32, lineHeight: 21 },
  }),
);
