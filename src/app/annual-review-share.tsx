import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SHARE_IMAGE_TIMEOUT_MS } from "@/config/annualReview";
import { localSqliteRepository } from "@/data/sqlite";
import { buildShareCard } from "@/domain/shareCard";
import { loadWrappedSnapshot } from "@/services/annualReview/loadSnapshot";
import { shareAnnualReviewImage } from "@/services/annualReview/shareImage";
import { showProUpsell } from "@/services/entitlement/upsell";
import { Button } from "@/ui/Button";
import ShareImage from "@/ui/share/ShareImage";
import { SHARE_FORMATS, type ShareFormat } from "@/ui/share/shareFormat";
import { colors, themedStyles } from "@/ui/theme";

/**
 * 年間振り返りのシェア画像 (docs/specs/annual-review.md #シェア画像)。Pro 機能。
 * 見えている画像がそのまま共有される。店名は、載せると選んだときだけ WebView へ渡す。
 */
export default function AnnualReviewShareScreen() {
  const insets = useSafeAreaInsets();
  const year = Number(useLocalSearchParams<{ year?: string }>().year);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [showNames, setShowNames] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; png: string | null } | null>(null);

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => localSqliteRepository.settings.getSettings(),
  });
  const isPro = settingsQuery.data?.proEntitlement ?? false;
  const snapshotQuery = useQuery({
    queryKey: ["annualReview", "wrapped", year],
    queryFn: () => loadWrappedSnapshot(year),
    enabled: Number.isInteger(year) && isPro,
  });
  const snapshot = snapshotQuery.data;
  const card = useMemo(
    () => (snapshot ? buildShareCard(snapshot, { showNames }) : null),
    [snapshot, showNames],
  );

  const requestKey = `${snapshotQuery.dataUpdatedAt}-${format}-${showNames}-${attempt}`;
  const png = result?.key === requestKey ? result.png : null;
  const failed = result?.key === requestKey && result.png === null;
  const finish = (key: string, value: string | null) => setResult({ key, png: value });

  // WebView 自体が動かないと失敗の知らせも来ないため、時間でも打ち切る。
  const waiting = card !== null && result?.key !== requestKey;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => finish(requestKey, null), SHARE_IMAGE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting, requestKey]);

  const share = useMutation({
    mutationFn: (image: string) => shareAnnualReviewImage(image, year),
    onError: () => Alert.alert("共有できませんでした", "もう一度お試しください。"),
  });

  if (settingsQuery.data && !isPro) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>シェア画像は Pro で作れます。</Text>
        <Button label="Pro で見る" onPress={() => showProUpsell("annual_review")} />
      </View>
    );
  }
  if (!Number.isInteger(year) || snapshotQuery.isError || settingsQuery.isError) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>
          振り返りを読み込めませんでした。戻って、もう一度開いてください。
        </Text>
      </View>
    );
  }
  if (snapshot && !card) {
    return (
      <View style={styles.message}>
        <Text style={styles.messageText}>この年はまだ行った記録がありません。</Text>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.preview}>
        {card && (
          <ShareImage
            // やり直すときは WebView ごと作り直す。
            key={attempt}
            requestKey={requestKey}
            card={card}
            format={format}
            onRendered={async (key, image) => finish(key, image)}
            onFailed={async (key, message) => {
              console.warn("share image failed", message);
              finish(key, null);
            }}
            dom={{
              scrollEnabled: false,
              contentInsetAdjustmentBehavior: "never",
              style: styles.web,
            }}
          />
        )}
        {!png && (
          <View style={styles.cover}>
            {failed ? (
              <>
                <Text style={styles.messageText}>画像を作れませんでした。</Text>
                <Button
                  label="もう一度作る"
                  variant="secondary"
                  onPress={() => setAttempt((value) => value + 1)}
                />
              </>
            ) : (
              <ActivityIndicator color={colors.primary} accessibilityLabel="画像を作っています" />
            )}
          </View>
        )}
      </View>

      <View style={styles.formats}>
        {(Object.keys(SHARE_FORMATS) as ShareFormat[]).map((id) => (
          <Pressable
            key={id}
            style={[styles.format, id === format && styles.formatActive]}
            onPress={() => setFormat(id)}
            accessibilityRole="button"
            accessibilityState={{ selected: id === format }}
          >
            <Text style={[styles.formatText, id === format && styles.formatTextActive]}>
              {SHARE_FORMATS[id].label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.option}>
        <Text style={styles.optionText}>お店の名前を載せる</Text>
        <Switch
          value={showNames}
          onValueChange={setShowNames}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.surface}
          accessibilityLabel="お店の名前を載せる"
        />
      </View>
      <Button
        label="この画像をシェア"
        icon="share-outline"
        disabled={!png || share.isPending}
        onPress={() => png && share.mutate(png)}
      />
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    screen: { flex: 1, paddingHorizontal: 20, paddingTop: 12, gap: 14 },
    preview: { flex: 1 },
    web: { flex: 1, backgroundColor: "transparent" },
    cover: {
      ...StyleSheet.absoluteFill,
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      backgroundColor: c.background,
    },
    message: { flex: 1, justifyContent: "center", padding: 32, gap: 16 },
    messageText: { fontSize: 15, lineHeight: 24, color: c.body, textAlign: "center" },
    formats: { flexDirection: "row", gap: 8 },
    format: {
      flex: 1,
      alignItems: "center",
      paddingVertical: 11,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    formatActive: { backgroundColor: c.primary, borderColor: c.primary },
    formatText: { fontSize: 14, fontWeight: "700", color: c.body },
    formatTextActive: { color: c.onPrimary },
    option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    optionText: { fontSize: 15, fontWeight: "600", color: c.ink },
  }),
);
