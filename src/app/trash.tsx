import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Pressable, SectionList, StyleSheet, Text, View } from "react-native";

import { TRASH_AUTO_PURGE_ENABLED, TRASH_RETENTION_DAYS } from "@/config/trash";
import { localSqliteRepository } from "@/data/sqlite";
import { formatDate } from "@/ui/dateLabels";
import { useSingleMutation } from "@/state/useSingleMutation";
import { LoadError } from "@/ui/LoadError";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { cardSurface, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { refreshAfterTrash } from "@/ui/useTrash";
import { Skeleton } from "@/ui/Skeleton";

interface TrashRow {
  kind: "restaurants" | "visits";
  id: string;
  title: string;
  detail: string;
  restoreUntil: string;
  imageUri?: string;
  /** 店がゴミ箱にある記録は、先に店を戻す。 */
  blocked?: boolean;
}

/** 消したお店と記録 (docs/specs/follow-up/data-protection.md SAFE01)。戻す・完全に消す。 */
export default function TrashScreen() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["trash"],
    queryFn: () => localSqliteRepository.trash.list(),
  });
  const shops: TrashRow[] = (data?.restaurants ?? []).map((item) => ({
    kind: "restaurants",
    id: item.restaurant.id,
    title: item.restaurant.name,
    detail: [
      `${formatDate(item.deletedAt)}に削除`,
      item.visitCount > 0 ? `行った記録${item.visitCount}件も戻ります` : "",
    ]
      .filter(Boolean)
      .join("・"),
    restoreUntil: item.restoreUntil,
    imageUri: item.restaurant.thumbnailUrl,
  }));
  const visits: TrashRow[] = (data?.visits ?? []).map((item) => ({
    kind: "visits",
    id: item.visit.id,
    title: `${item.restaurantName}　${formatDate(item.visit.visitedAt)}`,
    detail: item.restaurantDeleted
      ? "お店もゴミ箱にあります。先にお店を戻してください"
      : `${formatDate(item.deletedAt)}に削除`,
    restoreUntil: item.restoreUntil,
    imageUri: item.visit.photoUri,
    blocked: item.restaurantDeleted,
  }));
  const all = [...shops, ...visits];
  const chosen = all.filter((row) => selected.has(row.id));

  const mutation = useSingleMutation<number, { rows: TrashRow[]; action: "restore" | "purge" }>({
    mutationFn: ({ rows, action }) =>
      localSqliteRepository.transaction(async () => {
        const { trash } = localSqliteRepository;
        const ids = (kind: TrashRow["kind"]) =>
          rows.filter((row) => row.kind === kind).map((row) => row.id);
        if (action === "restore") {
          // 店を先に戻すと、同時に選んだその店の記録も戻せる。
          return (
            (await trash.restoreRestaurants(ids("restaurants"))) +
            (await trash.restoreVisits(ids("visits")))
          );
        }
        return (
          (await trash.purgeVisits(ids("visits"))) +
          (await trash.purgeRestaurants(ids("restaurants")))
        );
      }),
    onSuccess: (count, { rows, action }) => {
      setSelected(new Set());
      refreshAfterTrash(queryClient);
      const skipped = rows.length - count;
      showToast(
        action === "purge"
          ? "完全に削除しました"
          : `${count}件を元に戻しました${skipped > 0 ? `（${skipped}件は先にお店を戻してください）` : ""}`,
      );
    },
    onError: (_error, { action }) =>
      showToast(
        action === "restore"
          ? "元に戻せませんでした。もう一度お試しください"
          : "削除できませんでした。もう一度お試しください",
      ),
  });

  const confirmPurge = (rows: TrashRow[], title: string) => {
    const shopCount = rows.filter((row) => row.kind === "restaurants").length;
    const visitCount = rows.length - shopCount;
    Alert.alert(
      title,
      `${[
        shopCount > 0 ? `お店${shopCount}件（一緒に消した記録も）` : "",
        visitCount > 0 ? `記録${visitCount}件` : "",
      ]
        .filter(Boolean)
        .join("と")}を完全に削除します。この操作は元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        {
          text: "完全に削除",
          style: "destructive",
          onPress: () => mutation.mutate({ rows, action: "purge" }),
        },
      ],
    );
  };

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <View style={styles.screen}>
      <SectionList
        sections={[
          { title: "お店", data: shops },
          { title: "行った記録", data: visits },
        ].filter((section) => section.data.length > 0)}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <Text style={styles.note}>
            消したお店と記録は{TRASH_RETENTION_DAYS}日間を目安に残します。
            {TRASH_AUTO_PURGE_ENABLED
              ? "期限を過ぎると自動で完全に削除されます。"
              : "いまは期限を過ぎても自動では消えません。"}
            {"\n"}書き出したバックアップには、ゴミ箱の中身は入りません。
          </Text>
        }
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle}>
            {section.title}（{section.data.length}）
          </Text>
        )}
        renderItem={({ item }) => {
          const checked = selected.has(item.id);
          return (
            <View style={[styles.row, checked && styles.rowSelected]}>
              <Pressable
                style={styles.main}
                onPress={() => toggle(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={`${item.title}を選ぶ`}
              >
                <RestaurantImage
                  thumbnail
                  uri={item.imageUri}
                  style={styles.thumbnail}
                  iconSize={16}
                  showLabel={false}
                />
                <View style={styles.text}>
                  <Text style={styles.name}>{item.title}</Text>
                  <Text style={styles.meta}>{item.detail}</Text>
                  <Text style={styles.meta}>{formatDate(item.restoreUntil)}まで</Text>
                </View>
              </Pressable>
              {!item.blocked && (
                <Pressable
                  style={styles.restore}
                  onPress={() => mutation.mutate({ rows: [item], action: "restore" })}
                  disabled={mutation.isPending}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title}を元に戻す`}
                >
                  <Text style={styles.restoreLabel}>元に戻す</Text>
                </Pressable>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          isError ? (
            <LoadError onRetry={() => void refetch()} />
          ) : isLoading ? (
            <Skeleton kind="row" />
          ) : (
            <Text style={styles.empty}>ゴミ箱は空です。</Text>
          )
        }
      />
      {all.length > 0 && (
        <View style={styles.footer}>
          {chosen.length > 0 && (
            <Pressable
              style={styles.restore}
              disabled={mutation.isPending}
              onPress={() => mutation.mutate({ rows: chosen, action: "restore" })}
              accessibilityRole="button"
            >
              <Text style={styles.restoreLabel}>{chosen.length}件を元に戻す</Text>
            </Pressable>
          )}
          <Pressable
            style={styles.purge}
            disabled={mutation.isPending}
            onPress={() =>
              chosen.length > 0
                ? confirmPurge(chosen, "完全に削除")
                : confirmPurge(all, "ゴミ箱を空にする")
            }
            accessibilityRole="button"
          >
            <Text style={styles.purgeLabel}>
              {chosen.length > 0 ? `${chosen.length}件を完全に削除` : "ゴミ箱を空にする"}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1 },
    list: { padding: 20, gap: 10 },
    note: { fontSize: 13, lineHeight: 20, color: c.sub },
    sectionTitle: { fontSize: 14, fontWeight: "700", color: c.body, marginTop: 8 },
    row: {
      ...cardSurface(c),
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: 12,
    },
    rowSelected: { borderColor: c.primary, backgroundColor: c.primarySoft },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
    thumbnail: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.surfaceAlt },
    text: { flex: 1, gap: 3 },
    name: { fontSize: 15, fontWeight: "700", color: c.ink },
    meta: { fontSize: 12, color: c.sub },
    restore: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: radii.sm,
      backgroundColor: c.primarySoft,
    },
    restoreLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    footer: {
      flexDirection: "row",
      justifyContent: "flex-end",
      flexWrap: "wrap",
      gap: 10,
      paddingHorizontal: 20,
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    purge: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
    purgeLabel: { fontSize: 13, fontWeight: "700", color: c.danger },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40 },
  }),
);
