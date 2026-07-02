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

import { localSqliteRepository } from "@/data/sqlite";
import type { Revisit } from "@/domain/models";
import { Button } from "@/ui/Button";
import { StarRating } from "@/ui/StarRating";

/**
 * 訪問記録フォーム (docs/specs/home-and-decision-ux.md #記録うながし, #記録タブ思い出)。
 * 星評価だけでも完了でき、メモ・同行者・再訪意向は任意で残せる。
 */
export default function VisitFormScreen() {
  const { restaurantId, sessionId } = useLocalSearchParams<{
    restaurantId?: string;
    sessionId?: string;
  }>();
  const queryClient = useQueryClient();

  const [visitedDate, setVisitedDate] = useState(formatLocalDate(new Date()));
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [revisit, setRevisit] = useState<Revisit | undefined>(undefined);
  const [companion, setCompanion] = useState("");
  const [memo, setMemo] = useState("");

  const { data: restaurant } = useQuery({
    queryKey: ["restaurants", restaurantId],
    queryFn: () => localSqliteRepository.restaurants.findById(restaurantId!),
    enabled: !!restaurantId,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!restaurantId) {
        throw new Error("restaurant id is required");
      }
      return localSqliteRepository.visits.addVisit({
        restaurantId,
        decisionSessionId: sessionId,
        visitedAt: parseLocalDate(visitedDate).toISOString(),
        rating,
        revisit,
        companion: companion.trim() || undefined,
        memo: memo.trim() || undefined,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      router.back();
    },
    onError: () => {
      Alert.alert("記録できませんでした", "日付を YYYY-MM-DD 形式で入力してください。");
    },
  });

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>行った記録</Text>
          <Text style={styles.title}>{restaurant?.name ?? "お店"}</Text>
          {!!restaurant?.area && <Text style={styles.meta}>{restaurant.area}</Text>}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>行った日</Text>
          <TextInput
            style={styles.input}
            value={visitedDate}
            onChangeText={setVisitedDate}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
            keyboardType="numbers-and-punctuation"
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
            multiline
          />
        </View>

        <Button
          label="記録する"
          onPress={() => mutation.mutate()}
          disabled={mutation.isPending || !restaurantId}
        />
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: 20, gap: 18 },
  header: { gap: 4 },
  eyebrow: { fontSize: 12, color: "#6B7280", fontWeight: "700" },
  title: { fontSize: 24, fontWeight: "800" },
  meta: { fontSize: 13, color: "#6B7280" },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: "700", color: "#374151" },
  optional: { fontSize: 12, color: "#9CA3AF", fontWeight: "400" },
  input: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  memo: { minHeight: 96, textAlignVertical: "top" },
  clear: { color: "#6B7280", fontSize: 13, fontWeight: "600" },
  segmented: { flexDirection: "row", gap: 8 },
  segment: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  segmentOn: { backgroundColor: "#208AEF", borderColor: "#208AEF" },
  segmentLabel: { fontSize: 13, color: "#374151", fontWeight: "700" },
  segmentLabelOn: { color: "#FFFFFF" },
});
