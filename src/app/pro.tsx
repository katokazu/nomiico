import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { resolveUpsellReason } from "@/services/entitlement/upsell";
import { getProOffer, isPurchasesAvailable } from "@/services/purchases/revenueCat";
import { purchaseProAndSync, restoreAndSync } from "@/services/purchases/runtime";
import { Button } from "@/ui/Button";
import { colors, themedStyles } from "@/ui/theme";

/**
 * Pro で使えるようになる機能。実装済みのものだけを並べる (docs/specs/pro-features.md)。
 * androidOnly はいまの OS で使えない特典を出さないため(ウィジェットは Android 先行、ADR 0012)。
 */
const ALL_BENEFITS: readonly {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  androidOnly?: boolean;
}[] = [
  {
    icon: "albums-outline",
    title: "リスト分け",
    body: "「京都旅行」「会社近く」のようなリストを作り、切り替えるだけで今日の一店や決定モードの候補をその場所の店に絞れます。",
  },
  {
    icon: "today-outline",
    title: "ホーム画面ウィジェット",
    body: "アプリを開かなくても、今日の一店がホーム画面に出ます。",
    androidOnly: true,
  },
  {
    icon: "stats-chart-outline",
    title: "振り返りをすべて見る",
    body: "眠っている行きたい・訪問の推移・よく行く傾向・思い出ハイライトを見返せます。",
  },
  {
    icon: "calendar-outline",
    title: "年間振り返り",
    body: "眠っていたのに行けたお店や一番通ったお店を見返し、1年のまとめを画像にしてシェアできます。",
  },
  {
    icon: "images-outline",
    title: "写真ごとフルバックアップ",
    body: "登録した写真も含めて書き出し、機種変更のときにそのまま戻せます。",
  },
];

const BENEFITS = ALL_BENEFITS.filter((benefit) => !benefit.androidOnly || Platform.OS === "android");

/**
 * Pro のペイウォール (docs/specs/pro-features.md、docs/architecture/billing.md)。
 * 統計などのロック表示・設定画面から開く。買い切り 1 本。
 * 決定モード・保存フローの途中では開かない(広告に類するものを置かない原則)。
 */
export default function ProScreen() {
  // 文言はキーから引く。リンクで渡された任意の文章はそのまま表示しない。
  const reason = resolveUpsellReason(useLocalSearchParams().reason);
  const queryClient = useQueryClient();
  const available = isPurchasesAvailable();

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;

  const offerQuery = useQuery({
    queryKey: ["proOffer"],
    queryFn: getProOffer,
    enabled: available && !isPro,
  });

  const purchase = useMutation({
    mutationFn: () => {
      if (!offerQuery.data) throw new Error("no offer");
      return purchaseProAndSync(queryClient, offerQuery.data);
    },
    onSuccess: (result) => {
      if (result === "cancelled") return;
      if (result === "not_granted") {
        // 支払いは成立しているのに Pro が付いていない。成功とは言わず、復元と問い合わせを案内する。
        Alert.alert(
          "Pro の反映を確認できませんでした",
          "購入は完了しています。少し時間をおいて「購入を復元」を押してください。それでも Pro にならない場合は、設定の「ご意見・ご要望」からお知らせください。",
          [
            { text: "閉じる", style: "cancel" },
            { text: "購入を復元", onPress: () => restore.mutate() },
          ],
        );
        return;
      }
      Alert.alert("Pro になりました", "ありがとうございます！すべての Pro 機能が使えます。", [
        { text: "OK", onPress: () => router.back() },
      ]);
    },
    onError: () => {
      Alert.alert("購入できませんでした", "通信状況を確認して、もう一度お試しください。");
    },
  });

  const restore = useMutation({
    mutationFn: () => restoreAndSync(queryClient),
    onSuccess: (restoredPro) => {
      Alert.alert(
        restoredPro ? "購入を復元しました" : "復元できる購入はありませんでした",
        restoredPro
          ? "すべての Pro 機能が使えます。"
          : "購入に使ったストアのアカウントでサインインしているか確認してください。",
      );
    },
    onError: () => {
      Alert.alert("復元できませんでした", "通信状況を確認して、もう一度お試しください。");
    },
  });

  const busy = purchase.isPending || restore.isPending;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.container}>
      {reason && !isPro ? (
        <View style={styles.reason}>
          <Ionicons name="lock-closed" size={14} color={colors.primary} />
          <Text style={styles.reasonText}>{reason}</Text>
        </View>
      ) : null}

      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="star" size={28} color={colors.onPrimary} />
        </View>
        <Text style={styles.title}>nomiico Pro</Text>
        <Text style={styles.subtitle}>買い切り。一度の購入で、Pro の機能をずっと使えます。</Text>
      </View>

      <View style={styles.benefits}>
        {BENEFITS.map((benefit) => (
          <View key={benefit.title} style={styles.benefit}>
            <Ionicons name={benefit.icon} size={22} color={colors.primary} />
            <View style={styles.benefitText}>
              <Text style={styles.benefitTitle}>{benefit.title}</Text>
              <Text style={styles.benefitBody}>{benefit.body}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.free}>
        保存できるお店の数、決定モード、絞り込み、通知はずっと無料です。
      </Text>

      {isPro ? (
        <View style={styles.owned}>
          <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
          <Text style={styles.ownedText}>Pro をご利用中です。ありがとうございます！</Text>
        </View>
      ) : !available ? (
        <Text style={styles.notice}>
          このビルドでは、ストアでの購入はまだ使えません。設定画面の「Pro（テスト）」をオンにすると試せます。
        </Text>
      ) : offerQuery.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : !offerQuery.data ? (
        <View style={styles.actions}>
          <Text style={styles.notice}>ストアから価格を読み込めませんでした。</Text>
          <Button
            label="もう一度読み込む"
            icon="refresh-outline"
            variant="secondary"
            onPress={() => void offerQuery.refetch()}
          />
        </View>
      ) : (
        <View style={styles.actions}>
          <Button
            label={
              purchase.isPending
                ? "購入しています…"
                : `${offerQuery.data.priceString} で Pro にする`
            }
            icon="star"
            onPress={() => purchase.mutate()}
            disabled={busy}
          />
          <Text style={styles.priceNote}>買い切りです。毎月の支払いはありません。</Text>
        </View>
      )}

      {available && !isPro ? (
        <Pressable
          onPress={() => restore.mutate()}
          disabled={busy}
          style={styles.restore}
          accessibilityRole="button"
        >
          <Text style={styles.restoreText}>
            {restore.isPending ? "復元しています…" : "購入を復元"}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { padding: 20, gap: 20 },
    reason: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: c.primarySoft,
      borderRadius: 12,
      padding: 12,
    },
    reasonText: { flex: 1, fontSize: 13, fontWeight: "600", color: c.body },
    hero: { alignItems: "center", gap: 8, paddingTop: 4 },
    heroIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.primary,
    },
    title: { fontSize: 24, fontWeight: "800", color: c.ink },
    subtitle: { fontSize: 14, color: c.sub },
    benefits: {
      gap: 16,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      padding: 16,
    },
    benefit: { flexDirection: "row", gap: 12 },
    benefitText: { flex: 1, gap: 2 },
    benefitTitle: { fontSize: 15, fontWeight: "700", color: c.ink },
    benefitBody: { fontSize: 13, lineHeight: 19, color: c.sub },
    free: { fontSize: 13, lineHeight: 19, color: c.sub, textAlign: "center" },
    owned: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      padding: 12,
    },
    ownedText: { fontSize: 15, fontWeight: "700", color: c.ink },
    notice: { fontSize: 14, lineHeight: 20, color: c.sub, textAlign: "center" },
    actions: { gap: 8 },
    priceNote: { fontSize: 12, color: c.sub, textAlign: "center" },
    restore: { alignSelf: "center", padding: 8 },
    restoreText: { fontSize: 14, fontWeight: "600", color: c.primary },
  }),
);
