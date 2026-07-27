import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors, themedStyles } from "@/ui/theme";

import { localSqliteRepository } from "@/data/sqlite";
import type { Revisit, Visit } from "@/domain/models";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { DatePickerField } from "@/ui/DatePickerField";
import { StarRating } from "@/ui/StarRating";

/**
 * 訪問記録フォーム (docs/specs/home-and-decision-ux.md #記録うながし, #記録タブ思い出)。
 * 星評価だけでも完了でき、メモ・同行者・再訪意向は任意で残せる。
 * visitIdクエリがあれば既存記録の編集(記録タブのアイテムタップから)、無ければ新規記録。
 */
export default function VisitFormScreen() {
  const { restaurantId, sessionId, visitId } = useLocalSearchParams<{
    restaurantId?: string;
    sessionId?: string;
    visitId?: string;
  }>();

  const existingQuery = useQuery({
    queryKey: ["visits", "detail", visitId],
    queryFn: () => localSqliteRepository.visits.findById(visitId!),
    enabled: !!visitId,
  });

  if (visitId && existingQuery.isLoading) {
    return <View style={styles.flex} />;
  }

  const existing = existingQuery.data ?? null;
  return (
    <VisitFormBody
      key={existing?.id ?? "new"}
      restaurantId={existing?.restaurantId ?? restaurantId}
      sessionId={sessionId}
      existing={existing}
    />
  );
}

function VisitFormBody({
  restaurantId,
  sessionId,
  existing,
}: {
  restaurantId?: string;
  sessionId?: string;
  existing: Visit | null;
}) {
  const queryClient = useQueryClient();

  const [visitedDate, setVisitedDate] = useState(
    existing ? formatLocalDate(new Date(existing.visitedAt)) : formatLocalDate(new Date()),
  );
  const [rating, setRating] = useState<number | undefined>(existing?.rating);
  const [revisit, setRevisit] = useState<Revisit | undefined>(existing?.revisit);
  const [companion, setCompanion] = useState(existing?.companion ?? "");
  const [memo, setMemo] = useState(existing?.memo ?? "");

  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: !!restaurantId,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const visitedAt = parseLocalDate(visitedDate).toISOString();
      const optional = {
        rating,
        revisit,
        companion: companion.trim() || undefined,
        memo: memo.trim() || undefined,
      };
      if (!existing && !restaurantId) {
        throw new Error("restaurant id is required");
      }
      // 記録の追加/編集はrestaurantsの訪問集計(visited/visit_count/last_visited_at)の
      // 更新を伴う複数文になる。途中で失敗して集計だけずれることがないよう1コミットにする。
      return localSqliteRepository.transaction(async () => {
        if (existing) {
          // 任意項目はキーごと渡す(undefined=クリア。updateVisitのNULL上書き規約)。
          await localSqliteRepository.visits.updateVisit(existing.id, { visitedAt, ...optional });
          // 行った日を変えなければタイムライン上の位置は動かない。
          return { timelineOrderChanged: existing.visitedAt !== visitedAt };
        }
        await localSqliteRepository.visits.addVisit({
          restaurantId: restaurantId!,
          decisionSessionId: sessionId,
          visitedAt,
          ...optional,
        });
        // 新規記録は件数が増えるのでページ境界がずれる。
        return { timelineOrderChanged: true };
      });
    },
    onSuccess: ({ timelineOrderChanged }) => {
      if (timelineOrderChanged) {
        refreshVisitQueries(queryClient);
      } else {
        // 並びが変わらない編集でページを捨てると、読み込み済みのタイムラインが
        // 先頭まで巻き戻ってしまう。内容だけ取り直す。
        queryClient.invalidateQueries({ queryKey: ["visits"] });
      }
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      router.back();
    },
    onError: () => {
      Alert.alert("記録できませんでした", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useMutation({
    // 削除も残存記録からの集計再計算とセットなので1コミットにまとめる。
    mutationFn: () =>
      localSqliteRepository.transaction(() =>
        localSqliteRepository.visits.deleteVisit(existing!.id),
      ),
    onSuccess: () => {
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 決定セッションに紐づく記録を消すと、ホームの記録うながしが再び対象になる。
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      router.back();
    },
    onError: () => {
      Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const confirmDelete = () =>
    Alert.alert("記録を削除", "この訪問記録を削除しますか？元に戻せません。", [
      { text: "キャンセル", style: "cancel" },
      { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
    ]);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>{existing ? "記録を編集" : "行った記録"}</Text>
          <Text style={styles.title}>{restaurant?.name ?? "お店"}</Text>
          {!!restaurant?.areas.length && (
            <Text style={styles.meta}>{restaurant.areas.map((a) => a.name).join(" / ")}</Text>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>行った日</Text>
          {/* 未来日の訪問記録は作れない(今日まで)。 */}
          <DatePickerField
            value={visitedDate}
            onChange={setVisitedDate}
            maxDate={formatLocalDate(new Date())}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            評価 <Text style={styles.optional}>任意</Text>
          </Text>
          <StarRating value={rating ?? 0} onChange={setRating} size={30} />
          {rating !== undefined && (
            <Pressable onPress={() => setRating(undefined)} hitSlop={8}>
              <Text style={styles.clear}>評価を消す</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            また行きたい？ <Text style={styles.optional}>任意</Text>
          </Text>
          <View style={styles.segmented}>
            <RevisitButton label="また行きたい" value="yes" selected={revisit} onPress={setRevisit} />
            <RevisitButton label="うーん" value="meh" selected={revisit} onPress={setRevisit} />
            <RevisitButton label="もういい" value="no" selected={revisit} onPress={setRevisit} />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            誰と行ったか <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={styles.input}
            value={companion}
            onChangeText={setCompanion}
            placeholder="例: 友達、同僚、一人"
            placeholderTextColor={colors.faint}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            メモ <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={[styles.input, styles.memo]}
            value={memo}
            onChangeText={setMemo}
            placeholder="食べたもの、よかったことなど"
            placeholderTextColor={colors.faint}
            multiline
          />
        </View>

        <Button
          label={existing ? "保存する" : "記録する"}
          onPress={() => mutation.mutate()}
          disabled={mutation.isPending || (!existing && !restaurantId)}
        />

        {/* 削除は編集時のみ。誤操作を避けて保存ボタンから離した最下部に置く。 */}
        {!!existing && (
          <Pressable
            style={styles.deleteLink}
            onPress={confirmDelete}
            disabled={deleteMutation.isPending}
            hitSlop={6}
          >
            <Text style={styles.deleteLinkLabel}>この記録を削除</Text>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function RevisitButton({
  label,
  value,
  selected,
  onPress,
}: {
  label: string;
  value: Revisit;
  selected?: Revisit;
  onPress: (value: Revisit | undefined) => void;
}) {
  const active = selected === value;
  return (
    <Pressable
      onPress={() => onPress(active ? undefined : value)}
      style={[styles.segment, active && styles.segmentOn]}
    >
      <Text style={[styles.segmentLabel, active && styles.segmentLabelOn]}>{label}</Text>
    </Pressable>
  );
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("invalid date");
  }
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime()) || formatLocalDate(date) !== value) {
    throw new Error("invalid date");
  }
  return date;
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    container: { padding: 20, gap: 18 },
    header: { gap: 4 },
    eyebrow: { fontSize: 12, color: c.sub, fontWeight: "700" },
    title: { fontSize: 24, fontWeight: "800", color: c.ink },
    meta: { fontSize: 13, color: c.sub },
    field: { gap: 8 },
    label: { fontSize: 14, fontWeight: "700", color: c.body },
    optional: { fontSize: 12, color: c.faint, fontWeight: "400" },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    memo: { minHeight: 96, textAlignVertical: "top" },
    clear: { color: c.sub, fontSize: 13, fontWeight: "600" },
    segmented: { flexDirection: "row", gap: 8 },
    segment: {
      flex: 1,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: "center",
    },
    segmentOn: { backgroundColor: c.primary, borderColor: c.primary },
    segmentLabel: { fontSize: 13, color: c.body, fontWeight: "700" },
    segmentLabelOn: { color: c.onPrimary },
    deleteLink: { alignSelf: "center", paddingVertical: 8, paddingHorizontal: 12 },
    deleteLinkLabel: { fontSize: 14, fontWeight: "700", color: c.danger },
  }),
);
