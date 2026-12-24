import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { ImageReference } from "@/domain/models";
import { findBrokenImages } from "@/services/media/imageCheck";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { formatDate } from "@/ui/dateLabels";
import { pickImageFromLibrary } from "@/ui/imagePicker";
import { LoadError } from "@/ui/LoadError";
import { cardSurface, colors, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

const KIND_LABELS: Record<ImageReference["kind"], string> = {
  restaurant: "お店の写真",
  visit: "行った記録の写真",
  draft: "あとで整理の写真",
};

function open(reference: ImageReference): void {
  if (reference.inTrash) router.push("/trash");
  else if (reference.kind === "restaurant") {
    router.push({ pathname: "/restaurant/[id]", params: { id: reference.id } });
  } else if (reference.kind === "visit") {
    router.push({ pathname: "/visit-form", params: { visitId: reference.id } });
  } else router.push("/drafts");
}

/** 表示できない写真の一覧 (docs/specs/follow-up/data-protection.md SAFE07)。 */
export default function MissingImagesScreen() {
  const queryClient = useQueryClient();
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["missingImages"],
    queryFn: async () => findBrokenImages(await localSqliteRepository.images.listReferences()),
    gcTime: 0,
  });

  const mutation = useSingleMutation<
    "done" | "cancelled" | "changed",
    { reference: ImageReference; action: "replace" | "remove" }
  >({
    mutationFn: async ({ reference, action }) => {
      let uri: string | undefined;
      if (action === "replace") {
        uri = (await pickImageFromLibrary()) ?? undefined;
        if (!uri) return "cancelled";
      }
      const changed = await localSqliteRepository.images.replaceReference(reference, uri);
      return changed ? "done" : "changed";
    },
    onSuccess: (result, { action }) => {
      if (result === "cancelled") return;
      showToast(
        result === "changed"
          ? "ほかの操作で写真が変わっていました。もう一度確かめてください"
          : action === "replace"
            ? "写真を差し替えました"
            : "写真の参照を外しました。記録は残っています",
      );
      refreshRestaurantQueries(queryClient);
      refreshVisitQueries(queryClient);
      void refetch();
    },
    onError: () => showToast("変更できませんでした。もう一度お試しください"),
  });

  return (
    <FlatList
      data={data ?? []}
      keyExtractor={({ reference }) => `${reference.kind}:${reference.id}:${reference.path}`}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.note}>
            端末から失われたか、読めなくなった写真です。写真が無くても、お店や記録は残っています。
          </Text>
          <Button
            label={isFetching ? "調べています..." : "もう一度検査する"}
            icon="refresh"
            variant="secondary"
            onPress={() => void refetch()}
            disabled={isFetching}
          />
        </View>
      }
      renderItem={({ item: { reference, state } }) => (
        <View style={styles.card}>
          <Text style={styles.name}>{reference.title}</Text>
          <Text style={styles.meta}>
            {[
              KIND_LABELS[reference.kind],
              reference.at && formatDate(reference.at),
              state === "missing" ? "ファイルがありません" : "読み込めません",
              reference.inTrash && "ゴミ箱の中",
            ]
              .filter(Boolean)
              .join("・")}
          </Text>
          <View style={styles.actions}>
            <Action
              label="写真を選び直す"
              onPress={() => mutation.mutate({ reference, action: "replace" })}
              disabled={mutation.isPending}
            />
            <Action label="開く" onPress={() => open(reference)} />
            <Action
              label="参照だけ外す"
              disabled={mutation.isPending}
              onPress={() =>
                Alert.alert(
                  "写真の参照を外しますか？",
                  "お店や記録は残り、「画像を表示できません」が出なくなります。元には戻せません。",
                  [
                    { text: "キャンセル", style: "cancel" },
                    {
                      text: "外す",
                      style: "destructive",
                      onPress: () => mutation.mutate({ reference, action: "remove" }),
                    },
                  ],
                )
              }
            />
          </View>
        </View>
      )}
      ListEmptyComponent={
        isFetching ? (
          <ActivityIndicator color={colors.primary} />
        ) : isError ? (
          <LoadError onRetry={() => void refetch()} />
        ) : (
          <Text style={styles.empty}>表示できない写真はありません。</Text>
        )
      }
    />
  );
}

function Action({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={styles.action}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    list: { padding: 20, gap: 12 },
    header: { gap: 12 },
    note: { fontSize: 13, lineHeight: 20, color: c.sub },
    card: { ...cardSurface(c), borderRadius: 12, padding: 14, gap: 4 },
    name: { fontSize: 15, fontWeight: "700", color: c.ink },
    meta: { fontSize: 12, lineHeight: 18, color: c.sub },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    action: { minHeight: 48, justifyContent: "center", paddingRight: 16 },
    actionLabel: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
    empty: { fontSize: 14, color: c.sub, textAlign: "center", marginTop: 24 },
  }),
);
