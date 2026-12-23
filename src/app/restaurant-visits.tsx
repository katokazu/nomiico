import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { LoadError } from "@/ui/LoadError";
import { VisitCard } from "@/ui/VisitCard";
import { themedStyles } from "@/ui/theme";

/**
 * 訪問履歴の全件一覧。店舗詳細は直近数件のみなので、それ以上はここで見る。
 * 各記録のタップで編集(visit-form)へ(記録タブと同じ導線)。
 */
export default function RestaurantVisitsScreen() {
  const { restaurantId } = useLocalSearchParams<{ restaurantId: string }>();

  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId),
    enabled: !!restaurantId,
  });

  const { data: visits, isError, refetch } = useQuery({
    queryKey: ["visits", restaurantId],
    queryFn: () => localSqliteRepository.visits.listByRestaurant(restaurantId),
    enabled: !!restaurantId,
  });

  if (isError && !visits) return <LoadError onRetry={() => void refetch()} />;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>{restaurant?.name ?? "お店"}</Text>
        <Text style={styles.count}>{visits?.length ?? 0}件の記録</Text>
      </View>
      {(visits ?? []).map((visit) => (
        <VisitCard
          key={visit.id}
          visit={visit}
          onPress={() =>
            router.push({ pathname: "/visit-form" as never, params: { visitId: visit.id } })
          }
        />
      ))}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 12, paddingBottom: 32 },
    header: { gap: 2, marginBottom: 4 },
    title: { fontSize: 20, fontWeight: "800", color: c.ink },
    count: { fontSize: 13, color: c.sub },
  }),
);
