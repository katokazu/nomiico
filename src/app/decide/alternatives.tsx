import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { listAlternatives } from "@/domain/alternatives";
import { uniformPick } from "@/domain/decisionEngine";
import type { Restaurant } from "@/domain/models";
import { useGachaRequestStore } from "@/state/gachaRequestStore";
import { refreshDecisionQueries } from "@/state/decisionQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { LoadError } from "@/ui/LoadError";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { RouletteSpinner } from "@/ui/RouletteSpinner";
import { themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/**
 * スワイプ・みんなでで決めた店に行けなかったときの、残りの候補
 * (docs/specs/choice-and-visit.md G8)。集計や振り分けはやり直さず、残りから決め直す。
 */
export default function AlternativesScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const queryClient = useQueryClient();
  const putGachaRequest = useGachaRequestStore((state) => state.put);
  const [roulette, setRoulette] = useState<{ candidates: Restaurant[]; pick: Restaurant } | null>(
    null,
  );

  const query = useQuery({
    queryKey: ["restaurants", "alternatives", sessionId],
    queryFn: async () => {
      const session = await localSqliteRepository.decisions.getSession(sessionId);
      const { ids, leaders } = listAlternatives(session);
      const found = await localSqliteRepository.restaurants.findByIds(ids);
      const byId = new Map(
        found
          .filter((item) => !item.archived && !item.businessStatus)
          .map((item) => [item.id, item]),
      );
      return {
        session,
        restaurants: ids.flatMap((id) => byId.get(id) ?? []),
        leaders: leaders.flatMap((id) => byId.get(id) ?? []),
        tallies: new Map(session.candidates.map((item) => [item.restaurantId, item.tally])),
      };
    },
  });

  const decideMutation = useSingleMutation<string, string>({
    mutationFn: (restaurantId) =>
      localSqliteRepository.transaction(() =>
        localSqliteRepository.decisions.decideAlternative(sessionId, restaurantId),
      ),
    onSuccess: (newSessionId, restaurantId) => {
      refreshDecisionQueries(queryClient);
      setRoulette(null);
      router.replace({
        pathname: "/decide/result",
        params: { sessionId: newSessionId, restaurantId },
      });
    },
    onError: () => {
      setRoulette(null);
      showToast("決定を保存できませんでした。もう一度お試しください");
    },
  });

  if (query.isError) return <LoadError onRetry={() => void query.refetch()} />;
  if (!query.data) return <View style={styles.flex} />;
  const { session, restaurants, leaders, tallies } = query.data;

  if (roulette) {
    return (
      <RouletteSpinner
        candidates={roulette.candidates}
        onDone={() => decideMutation.mutate(roulette.pick.id)}
      />
    );
  }

  const undone = session.status === "undone";
  const chooseByConditions = () => {
    const request = putGachaRequest({
      source: "retry",
      excludeIds: session.decidedRestaurantId && !undone ? [session.decidedRestaurantId] : [],
      replacesSessionId: undone ? undefined : sessionId,
      filter: session.filters,
    });
    router.replace({ pathname: "/decide/gacha", params: { request } });
  };
  const unit = session.mode === "vote" ? "票" : session.mode === "ranking" ? "点" : null;

  return (
    <ScrollView style={styles.flex} contentContainerStyle={styles.container}>
      <Text style={styles.title}>
        {restaurants.length === 0
          ? "選べる候補は残っていません"
          : undone
            ? "候補から選び直せます"
            : "残りの候補から選べます"}
      </Text>
      {leaders.length > 1 && (
        <Button
          label={unit ? `同点${leaders.length}店からルーレットで決める` : "ルーレットで決める"}
          onPress={() => setRoulette({ candidates: leaders, pick: uniformPick(leaders) })}
          disabled={decideMutation.isPending}
        />
      )}
      {restaurants.map((restaurant) => (
        <View key={restaurant.id} style={styles.item}>
          <RestaurantListRow restaurant={restaurant} />
          <View style={styles.itemFooter}>
            {unit && (
              <Text style={styles.tally}>
                {tallies.get(restaurant.id) ?? 0}
                {unit}
              </Text>
            )}
            <View style={styles.flex}>
              <Button
                label="ここにする"
                variant="secondary"
                onPress={() => decideMutation.mutate(restaurant.id)}
                disabled={decideMutation.isPending}
              />
            </View>
          </View>
        </View>
      ))}
      <Button label="条件から選び直す" variant="secondary" onPress={chooseByConditions} />
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    container: { padding: 20, gap: 16, paddingBottom: 32 },
    title: { fontSize: 18, fontWeight: "800", color: c.ink },
    item: { gap: 8 },
    itemFooter: { flexDirection: "row", alignItems: "center", gap: 12 },
    tally: { fontSize: 15, fontWeight: "800", color: c.primaryDark, minWidth: 44 },
  }),
);
