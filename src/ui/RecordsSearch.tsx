import { Ionicons } from "@expo/vector-icons";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDeferredValue, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { withRestaurants } from "@/state/visitTimeline";
import { LoadError } from "@/ui/LoadError";
import { TimelineVisitCard } from "@/ui/TimelineVisitCard";
import { colors, themedStyles } from "@/ui/theme";
import { useScrollToTopOnTabPress } from "@/ui/useScrollToTopOnTabPress";

/**
 * 記録の検索 (docs/specs/choice-and-visit.md V7)。タイムラインに読み込んだ分だけでなく、
 * 過去のすべての記録から店名・メモ・同行者で探す。
 */
export function RecordsSearch({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState("");
  const query = useDeferredValue(input.trim());
  const listRef = useRef<FlatList>(null);
  useScrollToTopOnTabPress((animated) =>
    listRef.current?.scrollToOffset({ offset: 0, animated }),
  );
  const { data, isError, isPlaceholderData, refetch } = useQuery({
    placeholderData: keepPreviousData,
    queryKey: ["visits", "search", query],
    queryFn: async () => withRestaurants(await localSqliteRepository.visits.searchVisits(query)),
    enabled: query.length > 0,
  });

  return (
    <>
      <View style={styles.bar}>
        <View style={styles.box}>
          <Ionicons name="search" size={16} color={colors.faint} />
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="店名・メモ・一緒に行った人"
            placeholderTextColor={colors.faint}
            accessibilityLabel="記録を検索"
            autoCorrect={false}
            autoFocus
          />
          {input.length > 0 && (
            <Pressable
              onPress={() => setInput("")}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="検索する文字を消す"
            >
              <Ionicons name="close-circle" size={16} color={colors.faint} />
            </Pressable>
          )}
        </View>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
          <Text style={styles.close}>閉じる</Text>
        </Pressable>
      </View>
      {isError ? (
        <LoadError onRetry={() => void refetch()} />
      ) : (
        <FlatList
          ref={listRef}
          data={query ? (data ?? []) : []}
          keyExtractor={(item) => item.visit.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <TimelineVisitCard visit={item.visit} restaurant={item.restaurant} />
          )}
          ListHeaderComponent={
            query && data && data.length > 0 ? (
              <Text style={styles.count}>{data.length}件</Text>
            ) : null
          }
          ListEmptyComponent={
            query && data && !isPlaceholderData ? (
              <Text style={styles.empty}>
                当てはまる記録がありません。店名の一部や、メモの言葉でも探せます。
              </Text>
            ) : null
          }
        />
      )}
    </>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 14 },
    box: {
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
    input: { flex: 1, padding: 0, fontSize: 15, color: c.ink },
    close: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    list: { gap: 10, paddingVertical: 14 },
    count: { fontSize: 12, fontWeight: "700", color: c.sub },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 24 },
  }),
);
