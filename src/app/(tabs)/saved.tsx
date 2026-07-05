import { useQuery } from "@tanstack/react-query";
import { FlatList, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { RestaurantListRow } from "@/ui/RestaurantListRow";
import { RestaurantRegistrationActions } from "@/ui/RestaurantRegistrationActions";
import { themedStyles } from "@/ui/theme";

/**
 * 保存タブ (docs/specs/home-and-decision-ux.md #保存タブ)。
 *
 * TODO(実装): 一覧をそのまま「決める」入力に変える。並べ替え(行きたい度/古い順/未訪問)・
 * 絞り込み(エリア/ジャンル)をスワイプ・ガチャへそのまま渡す。左スワイプでarchived=1。
 */
export default function SavedScreen() {
  // 訪問済みも一覧に残す(list()の既定は未訪問のみのため明示)。アーカイブのみ除外。
  const { data: restaurants, isLoading } = useQuery({
    queryKey: ["restaurants", { includeVisited: true }],
    queryFn: () => localSqliteRepository.restaurants.list({ includeVisited: true }),
  });

  return (
    <View style={styles.container}>
      <RestaurantRegistrationActions title="お店を登録" />
      {!isLoading && (restaurants?.length ?? 0) === 0 && (
        <Text style={styles.empty}>保存したお店はまだありません。</Text>
      )}
      <FlatList
        data={restaurants ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          (restaurants?.length ?? 0) > 0 ? (
            <Text style={styles.listTitle}>最近保存したお店</Text>
          ) : null
        }
        renderItem={({ item }) => <RestaurantListRow restaurant={item} />}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20, gap: 16 },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 40 },
    list: { gap: 10 },
    listTitle: { fontSize: 16, fontWeight: "800", color: c.body, marginBottom: 2 },
  }),
);
