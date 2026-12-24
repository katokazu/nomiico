import { useQuery } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { draftTitle } from "@/domain/draft";
import type { Draft } from "@/domain/models";
import { Button } from "@/ui/Button";
import { relativeDateTime } from "@/ui/dateLabels";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { radii, themedStyles } from "@/ui/theme";
import { Skeleton } from "@/ui/Skeleton";

/**
 * あとで整理の一覧 (docs/specs/drafts.md D2)。選んでいるリストに関わらず全件を新しい順に出す。
 */
export default function DraftsScreen() {
  const { data: drafts, isLoading, isError, refetch } = useQuery({
    queryKey: ["drafts", "list"],
    queryFn: () => localSqliteRepository.drafts.list(),
  });
  const count = drafts?.length ?? 0;

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: count > 0 ? `あとで整理　${count}件` : "あとで整理",
          headerRight: () =>
            count > 1 ? (
              <Pressable
                onPress={() => router.push("/drafts-organize" as never)}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={styles.headerAction}>まとめて整理</Text>
              </Pressable>
            ) : null,
        }}
      />
      <FlatList
        data={drafts ?? []}
        keyExtractor={(draft) => draft.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <DraftRow draft={item} />}
        ListEmptyComponent={
          isLoading ? (
            <Skeleton kind="row" />
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                {isError
                  ? "読み込めませんでした。"
                  : "整理するものはありません。店名が分からないときも、メモ・画像・URLだけで残せます。"}
              </Text>
              {isError ? (
                <Button label="再試行" variant="secondary" onPress={() => void refetch()} />
              ) : (
                <Button
                  label="とりあえず保存"
                  icon="flash-outline"
                  onPress={() => router.push("/draft-form" as never)}
                />
              )}
            </View>
          )
        }
      />
    </View>
  );
}

function DraftRow({ draft }: { draft: Draft }) {
  const title = draftTitle(draft);
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.main}
        onPress={() => router.push(`/draft-form?id=${draft.id}` as never)}
        accessibilityRole="button"
        accessibilityLabel={`${title}を開く`}
      >
        {draft.imageUri && (
          <RestaurantImage
            thumbnail uri={draft.imageUri}
            style={styles.thumbnail}
            iconSize={18}
            showLabel={false}
          />
        )}
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
          <Text style={styles.meta}>
            {[relativeDateTime(draft.createdAt), draft.listName].filter(Boolean).join("　")}
          </Text>
        </View>
      </Pressable>
      <Pressable
        style={styles.register}
        onPress={() =>
          router.push({ pathname: "/restaurant-form", params: { draftId: draft.id } })
        }
        accessibilityRole="button"
        accessibilityLabel={`${title}を登録する`}
      >
        <Text style={styles.registerLabel}>登録する</Text>
      </Pressable>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    headerAction: { fontSize: 14, fontWeight: "700", color: c.primary },
    list: { padding: 20, gap: 10 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
    thumbnail: { width: 52, height: 52, borderRadius: 10, backgroundColor: c.surfaceAlt },
    text: { flex: 1, gap: 4 },
    title: { fontSize: 15, fontWeight: "600", color: c.ink, lineHeight: 21 },
    meta: { fontSize: 12, color: c.sub },
    register: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: 12,
      borderRadius: radii.sm,
      backgroundColor: c.primarySoft,
    },
    registerLabel: { fontSize: 13, fontWeight: "700", color: c.primaryDark },
    empty: { marginTop: 48, gap: 18 },
    emptyText: { fontSize: 14, color: c.sub, textAlign: "center", lineHeight: 21 },
  }),
);
