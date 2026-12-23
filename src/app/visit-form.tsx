import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { addDays, parseLocalDate, toLocalDate } from "@/domain/calendar";
import type { Revisit, Visit } from "@/domain/models";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { DatePickerField } from "@/ui/DatePickerField";
import { formatDate } from "@/ui/dateLabels";
import { ImagePickerField } from "@/ui/ImagePickerField";
import { LoadError } from "@/ui/LoadError";
import { StarRating } from "@/ui/StarRating";
import { useDiscardGuard } from "@/ui/useDiscardGuard";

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

  // 決定から開いたときは、その決定の記録がすでにあれば編集に切り替える(二重に作らない)。
  const initialQuery = useQuery({
    queryKey: ["visits", "form", visitId ?? null, sessionId ?? null],
    queryFn: async () => {
      const { visits, decisions } = localSqliteRepository;
      const existing = visitId
        ? await visits.findById(visitId)
        : sessionId
          ? await visits.findBySession(sessionId)
          : null;
      const decidedAt =
        !existing && sessionId ? (await decisions.getSession(sessionId)).completedAt : undefined;
      return { existing, decidedAt };
    },
    // 入力中に取り直して、書きかけの内容を初期値へ戻さない。
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

  if (initialQuery.isError) return <LoadError onRetry={() => void initialQuery.refetch()} />;
  if (!initialQuery.data) return <View style={styles.flex} />;

  const { existing, decidedAt } = initialQuery.data;
  if (visitId && !existing) {
    return (
      <View style={styles.missing}>
        <Text style={styles.meta}>この記録はすでに削除されています。</Text>
        <Button label="閉じる" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  return (
    <VisitFormBody
      key={existing?.id ?? "new"}
      restaurantId={existing?.restaurantId ?? restaurantId}
      sessionId={sessionId}
      existing={existing}
      decidedAt={decidedAt}
    />
  );
}

function VisitFormBody({
  restaurantId,
  sessionId,
  existing,
  decidedAt,
}: {
  restaurantId?: string;
  sessionId?: string;
  existing: Visit | null;
  /** 決定から開いたときの決定日時。行った日の初期値にする。 */
  decidedAt?: string;
}) {
  const queryClient = useQueryClient();

  const today = toLocalDate(new Date());
  const yesterday = toLocalDate(addDays(new Date(), -1));
  const [initialDate] = useState(() =>
    toLocalDate(new Date(existing?.visitedAt ?? decidedAt ?? Date.now())),
  );
  const [visitedDate, setVisitedDate] = useState(initialDate);
  const [photoUri, setPhotoUri] = useState(existing?.photoUri);
  // 写真の撮影日は候補として見せるだけで、押されるまで日付を変えない。
  const [takenOn, setTakenOn] = useState<string>();
  const [rating, setRating] = useState<number | undefined>(existing?.rating);
  const [revisit, setRevisit] = useState<Revisit | undefined>(existing?.revisit);
  const [companion, setCompanion] = useState(existing?.companion ?? "");
  const [memo, setMemo] = useState(existing?.memo ?? "");

  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: !!restaurantId,
  });

  const { data: previousVisit } = useQuery({
    queryKey: ["visits", restaurantId, "latest"],
    queryFn: async () =>
      (await localSqliteRepository.visits.listByRestaurant(restaurantId!))[0] ?? null,
    enabled: !existing && !!restaurantId,
  });

  const dirty =
    visitedDate !== initialDate ||
    photoUri !== existing?.photoUri ||
    rating !== existing?.rating ||
    revisit !== existing?.revisit ||
    companion !== (existing?.companion ?? "") ||
    memo !== (existing?.memo ?? "");
  const leave = useDiscardGuard({ dirty });

  const mutation = useSingleMutation({
    lockAfterSuccess: true,
    mutationFn: async () => {
      const date = parseLocalDate(visitedDate);
      if (!date) throw new Error("invalid date");
      const visitedAt = date.toISOString();
      const optional = {
        rating,
        revisit,
        companion: companion.trim() || undefined,
        memo: memo.trim() || undefined,
        photoUri,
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
      leave(() => router.back());
    },
    onError: () => {
      Alert.alert("記録できませんでした", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useSingleMutation({
    lockAfterSuccess: true,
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
      leave(() => router.back());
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
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.eyebrow}>{existing ? "記録を編集" : "行った記録"}</Text>
          <Text style={styles.title}>{restaurant?.name ?? "お店"}</Text>
          {!!restaurant?.areas.length && (
            <Text style={styles.meta}>{restaurant.areas.map((a) => a.name).join(" / ")}</Text>
          )}
        </View>

        {previousVisit && (
          <View style={styles.previous}>
            <Text style={styles.previousTitle}>
              前回の訪問　{formatDate(previousVisit.visitedAt)}
            </Text>
            <Text style={styles.previousMemo}>{previousVisit.memo ?? "メモはありません"}</Text>
          </View>
        )}

        <View style={styles.field}>
          <Text style={styles.label}>行った日</Text>
          {/* 未来日の訪問記録は作れない(今日まで)。 */}
          <DatePickerField
            value={visitedDate}
            onChange={setVisitedDate}
            maxDate={today}
          />
          <View style={styles.quickDates}>
            <QuickDate
              label="今日"
              selected={visitedDate === today}
              onPress={() => setVisitedDate(today)}
            />
            <QuickDate
              label="昨日"
              selected={visitedDate === yesterday}
              onPress={() => setVisitedDate(yesterday)}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            写真 <Text style={styles.optional}>任意</Text>
          </Text>
          <ImagePickerField
            value={photoUri}
            onChange={(uri, date) => {
              setPhotoUri(uri);
              setTakenOn(date);
            }}
          />
          {takenOn && takenOn !== visitedDate && (
            <View style={styles.takenOn}>
              <Text style={styles.takenOnText}>写真の撮影日は{takenOn.replaceAll("-", "/")}です</Text>
              <Pressable
                onPress={() => setVisitedDate(takenOn)}
                hitSlop={10}
                accessibilityRole="button"
              >
                <Text style={styles.takenOnAction}>この日に変更</Text>
              </Pressable>
            </View>
          )}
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

function QuickDate({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.quickDate, selected && styles.quickDateOn]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      <Text style={[styles.quickDateLabel, selected && styles.quickDateLabelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    container: { padding: 20, gap: 18 },
    missing: { flex: 1, justifyContent: "center", gap: 14, padding: 20 },
    header: { gap: 4 },
    previous: { gap: 4, padding: 12, borderRadius: 10, backgroundColor: c.surfaceAlt },
    previousTitle: { fontSize: 13, fontWeight: "700", color: c.body },
    previousMemo: { fontSize: 13, color: c.sub, lineHeight: 19 },
    quickDates: { flexDirection: "row", gap: 8 },
    quickDate: {
      minHeight: 40,
      justifyContent: "center",
      paddingHorizontal: 20,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
    },
    quickDateOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    quickDateLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    quickDateLabelOn: { color: c.primaryDark },
    takenOn: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
    takenOnText: { fontSize: 13, color: c.sub },
    takenOnAction: { fontSize: 14, fontWeight: "700", color: c.primaryDark },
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
