import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useRef } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { describeCandidateFilter } from "@/domain/candidateFilterCriteria";
import type { CriteriaLookups } from "@/domain/criteriaParts";
import { decisionMethodLabel } from "@/domain/decisionHistory";
import type { DecisionHistoryEntry } from "@/domain/models";
import { useCriteriaLookups } from "@/state/useCriteriaLookups";
import { relativeDateTime } from "@/ui/dateLabels";
import { LoadError } from "@/ui/LoadError";
import { cardSurface, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useUndoDecision } from "@/ui/useUndoDecision";
import { Skeleton } from "@/ui/Skeleton";
import { Button } from "@/ui/Button";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";

const PAGE_SIZE = 30;

/**
 * 決定履歴 (docs/specs/follow-up/decision.md PICK06)。決めた店だけを新しい順に出す。
 * 閲覧履歴・ガチャの中の抽選履歴・訪問記録とは別のもの。
 */
export function DecisionHistory() {
  const lookups = useCriteriaLookups();
  const undo = useUndoDecision();
  const query = useInfiniteQuery({
    queryKey: ["decisionHistory"],
    queryFn: ({ pageParam }) =>
      localSqliteRepository.decisions.listHistory({ limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.length === PAGE_SIZE ? pages.length * PAGE_SIZE : undefined,
  });
  const listRef = useRef<FlatList<DecisionHistoryEntry>>(null);
  useScrollToTopOnTabPress((animated) =>
    listRef.current?.scrollToOffset({ offset: 0, animated }),
  );
  const entries = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);

  if (query.isError && !query.data) return <LoadError onRetry={() => void query.refetch()} />;

  const confirmUndo = (entry: DecisionHistoryEntry) =>
    void undo.confirm({
      sessionId: entry.id,
      name: entry.restaurant?.name,
      onUndone: () => {
        if (entry.mode !== "gacha") {
          showToast("決定を取り消しました。候補から選び直せます");
          router.push({
            pathname: "/decide/alternatives" as never,
            params: { sessionId: entry.id },
          });
          return;
        }
        showToast(
          entry.origin
            ? "決定を取り消しました"
            : "決定を取り消しました。抽選の結果は残っていないため、前の結果には戻れません",
        );
      },
    });

  return (
    <FlatList
      ref={listRef}
      data={entries}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
      }}
      ListEmptyComponent={
        query.isPending ? (
          <Skeleton kind="row" />
        ) : (
          <View style={styles.emptyBox}>
            <Text style={styles.empty}>
              決定履歴はまだありません。ホームやガチャで「ここにする」を押すと、ここに残ります。
            </Text>
            <Button
              label="ガチャで決める"
              icon="dice-outline"
              onPress={() => router.push("/decide/gacha")}
            />
          </View>
        )
      }
      renderItem={({ item }) => (
        <HistoryCard
          entry={item}
          lookups={lookups}
          onUndo={() => confirmUndo(item)}
          undoing={undo.isPending}
        />
      )}
    />
  );
}

function HistoryCard({
  entry,
  lookups,
  onUndo,
  undoing,
}: {
  entry: DecisionHistoryEntry;
  lookups: CriteriaLookups;
  onUndo: () => void;
  undoing: boolean;
}) {
  const { restaurant, status, filters } = entry;
  const canOpen = !!restaurant && !restaurant.inTrash;
  const state =
    status === "undone"
      ? "取り消した決定"
      : status === "replaced"
        ? "別のお店に決め直した"
        : entry.visitId
          ? "行った記録あり"
          : "行った記録なし";
  return (
    <Pressable
      style={[styles.card, status !== "completed" && styles.inactive]}
      disabled={!canOpen}
      onPress={() => router.push({ pathname: "/restaurant/[id]", params: { id: restaurant!.id } })}
      accessibilityRole={canOpen ? "button" : undefined}
    >
      <Text style={styles.meta}>{relativeDateTime(entry.decidedAt)}</Text>
      <Text style={styles.name}>
        {restaurant?.name ?? "削除したお店"}
        {restaurant?.inTrash ? "（ゴミ箱にあります）" : ""}
      </Text>
      <Text style={styles.meta}>{decisionMethodLabel(entry)}</Text>
      {/* 今日の一店と詳細からの決定には、条件を選ぶところが無い。 */}
      {!entry.origin && (
        <Text style={styles.meta} numberOfLines={2}>
          {filters ? describeCandidateFilter(filters, lookups) : "条件の記録がありません"}
        </Text>
      )}
      <View style={styles.footer}>
        <Text style={[styles.state, entry.visitId && styles.visited]}>
          {status !== "completed" && entry.visitId ? `${state}・行った記録あり` : state}
        </Text>
        {entry.undoable && (
          <Pressable
            onPress={onUndo}
            disabled={undoing}
            style={styles.undo}
            accessibilityRole="button"
          >
            <Text style={styles.undoText}>決定を取り消す</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    list: { gap: 10, padding: 20, paddingBottom: 32 },
    emptyBox: { gap: 16 },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40, lineHeight: 21 },
    card: { ...cardSurface(c), borderRadius: 14, padding: 14, gap: 4 },
    inactive: { backgroundColor: c.surfaceAlt },
    name: { fontSize: 16, fontWeight: "700", color: c.ink },
    meta: { fontSize: 13, color: c.sub, lineHeight: 18 },
    footer: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      columnGap: 12,
      minHeight: 32,
    },
    state: { fontSize: 13, fontWeight: "700", color: c.sub },
    visited: { color: c.success },
    undo: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
    undoText: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
  }),
);
