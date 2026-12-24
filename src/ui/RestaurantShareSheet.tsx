import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import {
  buildRestaurantShareText,
  defaultShareIntro,
  SHARE_SIGNATURE,
  toShareItem,
  type ShareContext,
} from "@/services/share/buildRestaurantShareText";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Modal } from "@/ui/AppModal";
import { Button } from "@/ui/Button";
import { colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";

/**
 * 店舗・候補を友人へ送る文面の確認 (docs/specs/restaurant-sharing.md S3・S4)。
 *
 * 開いた時点の候補を固定し、見えている文字だけを OS の共有へ渡す。
 * 共有しても決定・再抽選・訪問・提案日時は変えない。送信できたかは分からないので、完了とは言わない。
 * 開くときにだけ描画すること(開いた時点の候補を初期値に使うため)。
 */
export function RestaurantShareSheet({
  context,
  restaurants,
  onClose,
}: {
  context: ShareContext;
  restaurants: Restaurant[];
  onClose: () => void;
}) {
  const [items, setItems] = useState(() => restaurants.map(toShareItem));
  const [intro, setIntro] = useState(() => defaultShareIntro(context, restaurants.length));
  const [signature, setSignature] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const text = buildRestaurantShareText(items, { intro, signature });

  /** 開いている間に削除・アーカイブされた店が混ざらないか確かめる。変わったら送らずに見せ直す。 */
  const recheck = async (): Promise<boolean> => {
    const found = await localSqliteRepository.restaurants.findByIds(items.map((item) => item.id));
    const alive = new Set(found.filter((item) => !item.archived).map((item) => item.id));
    const missing = items.filter((item) => !alive.has(item.id));
    // アーカイブ中の店を本人が詳細から共有するのは妨げない。
    if (missing.length === 0 || context === "restaurant") return found.length === items.length;
    setItems(items.filter((item) => alive.has(item.id)));
    setNotice("保存一覧からなくなったお店を外しました。内容を確認してください。");
    return false;
  };

  const shareMutation = useSingleMutation<"shared" | "changed">({
    mutationFn: async () => {
      if (!(await recheck())) return "changed";
      await Share.share({ message: text });
      return "shared";
    },
    onSuccess: (result) => {
      if (result === "shared") onClose();
      else if (context === "restaurant") setNotice("このお店は削除されています。");
    },
    onError: () => setNotice("共有できませんでした。もう一度試すか、文面をコピーしてください。"),
  });

  const copy = async () => {
    try {
      if (!(await recheck())) return;
      await Clipboard.setStringAsync(text);
      onClose();
      showToast("文面をコピーしました");
    } catch {
      setNotice("コピーできませんでした。もう一度お試しください。");
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel="閉じる" />
        <View style={styles.sheet}>
          <Text style={styles.title}>
            {context === "decided"
              ? "決まったお店を共有"
              : items.length > 1
                ? "この候補を共有"
                : "このお店を共有"}
          </Text>
          <TextInput
            style={styles.intro}
            value={intro}
            onChangeText={setIntro}
            placeholder="ひとこと（なくてもOK）"
            placeholderTextColor={colors.faint}
            accessibilityLabel="冒頭のひとこと"
            multiline
          />
          <Text style={styles.label}>送る内容</Text>
          <ScrollView style={styles.preview} contentContainerStyle={styles.previewContent}>
            <Text style={styles.previewText} selectable>
              {text}
            </Text>
          </ScrollView>
          <View style={styles.signature}>
            <Text style={styles.signatureText}>「{SHARE_SIGNATURE}」を付ける</Text>
            <Switch
              value={signature}
              onValueChange={setSignature}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
              accessibilityLabel={`「${SHARE_SIGNATURE}」を付ける`}
            />
          </View>
          {notice && (
            <Text style={styles.notice} accessibilityLiveRegion="polite">
              {notice}
            </Text>
          )}
          <Button
            label="共有先を選ぶ"
            icon="share-outline"
            onPress={() => shareMutation.mutate()}
            disabled={shareMutation.isPending || items.length === 0}
          />
          <View style={styles.links}>
            <Pressable style={styles.link} onPress={() => void copy()} accessibilityRole="button">
              <Text style={styles.linkText}>文面をコピー</Text>
            </Pressable>
            <Pressable style={styles.link} onPress={onClose} accessibilityRole="button">
              <Text style={styles.linkText}>閉じる</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.backdrop },
    dismiss: { flex: 1, minHeight: 40 },
    sheet: {
      flexShrink: 1,
      gap: 12,
      padding: 20,
      paddingBottom: 28,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      backgroundColor: c.background,
    },
    title: { fontSize: 18, fontWeight: "800", color: c.ink },
    label: { fontSize: 12, fontWeight: "700", color: c.sub },
    intro: {
      maxHeight: 90,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      backgroundColor: c.surface,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      color: c.ink,
    },
    preview: {
      flexGrow: 0,
      flexShrink: 1,
      maxHeight: 280,
      borderRadius: radii.sm,
      backgroundColor: c.surfaceAlt,
    },
    previewContent: { padding: 14 },
    previewText: { fontSize: 14, lineHeight: 21, color: c.body },
    signature: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    signatureText: { fontSize: 14, color: c.body, flexShrink: 1 },
    notice: { fontSize: 13, lineHeight: 19, color: c.danger },
    links: { flexDirection: "row", justifyContent: "center", gap: 32 },
    link: { minHeight: 44, justifyContent: "center" },
    linkText: { fontSize: 14, fontWeight: "700", color: c.primary },
  }),
);
