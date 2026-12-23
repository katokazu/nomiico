import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { localSqliteRepository } from "@/data/sqlite";
import { DraftConflictError, hasDraftContent, isEmptyDraftForm, splitDraftUrls } from "@/domain/draft";
import type { Draft } from "@/domain/models";
import { extractUrls, tryNormalizeUrl } from "@/domain/urlNormalize";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { formatDate } from "@/ui/dateLabels";
import { ViewableImage } from "@/ui/ImageViewer";
import { pickImage } from "@/ui/imagePicker";
import { showDraftSavedToast } from "@/ui/registrationActions";
import { colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { UrlFields } from "@/ui/UrlFields";
import { useDiscardGuard } from "@/ui/useDiscardGuard";

/**
 * とりあえず保存 (docs/specs/drafts.md D1・D2)。店名を調べずに、メモ・画像・URLのどれかで残す。
 * id 付きで開くと保存済みの下書きの確認・追記・削除になる。
 */
export default function DraftFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useQuery({
    queryKey: ["drafts", id],
    queryFn: () => localSqliteRepository.drafts.findById(id as string),
    enabled: !!id,
    refetchOnMount: "always",
  });
  // 開いたときの内容で一度だけ初期化し、裏の再取得で入力を巻き戻さない。
  const [opened, setOpened] = useState<Draft | null>(null);
  if (id && !opened && query.isFetchedAfterMount && query.data) setOpened(query.data);

  if (!id || opened) return <DraftFormBody key={opened?.id} draft={opened ?? undefined} />;
  return (
    <View style={styles.center}>
      {query.isFetchedAfterMount ? (
        <>
          <Text style={styles.note}>
            {query.isError
              ? "読み込めませんでした。"
              : "この下書きはすでに登録または削除されています。"}
          </Text>
          <Button label="閉じる" variant="secondary" onPress={() => router.back()} />
        </>
      ) : (
        <ActivityIndicator />
      )}
    </View>
  );
}

function DraftFormBody({ draft }: { draft?: Draft }) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [memo, setMemo] = useState(draft?.memo ?? "");
  const [imageUri, setImageUri] = useState(draft?.imageUri);
  const [urls, setUrls] = useState<string[]>(draft?.urls ?? []);
  const [picking, setPicking] = useState(false);
  const pickingRef = useRef(false);

  const { urls: validUrls, invalid } = splitDraftUrls(urls);
  const dirty =
    memo !== (draft?.memo ?? "") ||
    imageUri !== draft?.imageUri ||
    JSON.stringify(urls.filter((url) => url.trim())) !== JSON.stringify(draft?.urls ?? []);
  const canSave =
    hasDraftContent({ memo, imageUri, urls: validUrls, form: draft?.form }) || invalid.length > 0;

  type After = "close" | "register" | "read" | "append";
  const saveMutation = useSingleMutation<Draft, { memo: string; after: After }>({
    lockAfterSuccess: true,
    mutationFn: async (input) => {
      const content = { memo: input.memo, imageUri, urls: validUrls };
      if (draft) {
        return dirty
          ? localSqliteRepository.drafts.update(draft.id, content, draft.updatedAt)
          : draft;
      }
      const activeList = await localSqliteRepository.lists.getActiveList();
      return localSqliteRepository.drafts.create({ ...content, listId: activeList?.id });
    },
    onSuccess: (saved, { after }) => {
      refreshRestaurantQueries(queryClient);
      leave(() => {
        if (after === "close") {
          router.back();
          showDraftSavedToast(queryClient, saved, { created: !draft });
        } else if (after === "append") {
          router.replace(`/append-to-restaurant?draftId=${saved.id}` as never);
        } else {
          router.replace({
            pathname: "/restaurant-form",
            params: { draftId: saved.id, ...(after === "read" ? { ocr: "1" } : {}) },
          });
        }
      });
    },
    onError: (error) =>
      Alert.alert(
        "保存に失敗しました",
        error instanceof DraftConflictError
          ? error.message
          : "入力した内容は残っています。もう一度お試しください。",
      ),
  });
  const deleteMutation = useSingleMutation({
    lockAfterSuccess: true,
    mutationFn: () => localSqliteRepository.drafts.delete(draft!.id),
    onSuccess: () => {
      refreshRestaurantQueries(queryClient);
      leave(() => {
        router.back();
        showToast("下書きを削除しました");
      });
    },
    onError: () => Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。"),
  });

  const save = (after: After = "close") => {
    if (invalid.length === 0) {
      saveMutation.mutate({ memo, after });
      return;
    }
    // URLとして読めない文字を黙って捨てない。
    Alert.alert("URLとして開けない入力があります", invalid.join("\n"), [
      { text: "修正する", style: "cancel" },
      {
        text: "メモに入れて保存",
        onPress: () =>
          saveMutation.mutate({
            memo: [memo.trim(), ...invalid].filter(Boolean).join("\n"),
            after,
          }),
      },
    ]);
  };

  const leave = useDiscardGuard({
    dirty,
    onSaveDraft: !draft && canSave ? () => save() : undefined,
  });

  const pick = async (source: "camera" | "library") => {
    if (pickingRef.current) return;
    pickingRef.current = true;
    setPicking(true);
    try {
      const picked = await pickImage(source);
      if (picked) setImageUri(picked.uri);
    } finally {
      pickingRef.current = false;
      setPicking(false);
    }
  };

  const pasteUrl = async () => {
    const text = await Clipboard.getStringAsync().catch(() => "");
    const found = extractUrls(text);
    if (found.length === 0) {
      setUrls((current) => (current.length > 0 ? current : [""]));
      showToast("コピーした文字にURLがありませんでした");
      return;
    }
    setUrls((current) => {
      const known = new Set(current.map((url) => tryNormalizeUrl(url)));
      return [
        ...current.filter((url) => url.trim()),
        ...found.filter((url) => !known.has(tryNormalizeUrl(url))),
      ];
    });
  };

  const confirmDelete = () =>
    Alert.alert("下書きを削除", "この下書きを削除しますか？元に戻せません。", [
      { text: "キャンセル", style: "cancel" },
      { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
    ]);

  const busy = saveMutation.isPending || deleteMutation.isPending || picking;
  const formNotes = describeDraftForm(draft);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen
        options={{
          title: draft ? "あとで整理" : "とりあえず保存",
          // Android はタイトルが左寄せで「閉じる」と詰まるため、ほかの画面と同じ標準の戻る矢印を使う。
          // iOS のモーダルには戻る矢印が出ないので、文字のボタンを置く（タイトルは中央）。
          headerLeft:
            Platform.OS === "ios"
              ? () => (
                  <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button">
                    <Text style={styles.headerClose}>閉じる</Text>
                  </Pressable>
                )
              : undefined,
          headerRight: () => (
            <Pressable
              onPress={() => save()}
              disabled={!canSave || busy}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave || busy }}
              style={[styles.headerSave, (!canSave || busy) && styles.disabled]}
            >
              <Text style={styles.headerSaveLabel}>保存</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextInput
          style={styles.memo}
          value={memo}
          onChangeText={setMemo}
          placeholder="例: 田中さんが言っていた渋谷の焼肉屋"
          placeholderTextColor={colors.faint}
          accessibilityLabel="メモ"
          multiline
          autoFocus={!draft}
        />
        {imageUri && (
          <View>
            <ViewableImage uri={imageUri} style={styles.image} iconSize={32} />
            <Pressable
              style={styles.removeImage}
              onPress={() => setImageUri(undefined)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="画像を外す"
            >
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        )}
        <View style={styles.tools}>
          <Tool icon="camera-outline" label="撮影" onPress={() => pick("camera")} disabled={busy} />
          <Tool
            icon="images-outline"
            label={imageUri ? "画像を変更" : "画像を追加"}
            onPress={() => pick("library")}
            disabled={busy}
          />
          <Tool icon="link-outline" label="URLを貼り付け" onPress={pasteUrl} disabled={busy} />
        </View>
        {urls.length > 0 && <UrlFields urls={urls} onChange={setUrls} />}
        {!draft && <Text style={styles.note}>店名はあとから入力できます</Text>}

        {draft && (
          <>
            {formNotes.length > 0 && (
              <View style={styles.formNotes}>
                <Text style={styles.note}>入力途中の内容</Text>
                <Text style={styles.formText}>{formNotes.join("\n")}</Text>
              </View>
            )}
            <Text style={styles.note}>
              {[formatDate(draft.createdAt) + " に保存", draft.listName].filter(Boolean).join("・")}
            </Text>
            <Button
              label="登録する"
              icon="restaurant-outline"
              onPress={() => save("register")}
              disabled={busy || !canSave}
            />
            {!!imageUri && (
              <Button
                label="画像を読み取って登録"
                icon="scan-outline"
                variant="secondary"
                onPress={() => save("read")}
                disabled={busy}
              />
            )}
            <Button
              label="登録済みのお店に追加"
              icon="add-circle-outline"
              variant="secondary"
              onPress={() => save("append")}
              disabled={busy || !canSave}
            />
            <Pressable
              style={styles.delete}
              onPress={confirmDelete}
              disabled={busy}
              accessibilityRole="button"
            >
              <Ionicons name="trash-outline" size={16} color={colors.danger} />
              <Text style={styles.deleteLabel}>この下書きを削除</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** 登録フォームで途中まで入れた項目。この画面では編集せず、残っていることだけ示す。 */
function describeDraftForm(draft: Draft | undefined): string[] {
  const form = draft?.form;
  if (!form || isEmptyDraftForm(form)) return [];
  const labels = [...(form.genres ?? []), ...(form.areas ?? []), ...(form.tags ?? [])];
  return [
    form.name && `店名：${form.name}`,
    form.address && `住所：${form.address}`,
    form.phone && `電話番号：${form.phone}`,
    labels.length > 0 && `ラベル：${labels.map((label) => label.name).join("、")}`,
  ].filter((line): line is string => !!line);
}

function Tool({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      style={[styles.tool, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={18} color={colors.primary} />
      <Text style={styles.toolLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    flex: { flex: 1 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 20 },
    container: { padding: 20, gap: 16 },
    headerClose: { fontSize: 15, fontWeight: "600", color: c.sub },
    headerSave: {
      backgroundColor: c.primary,
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 7,
    },
    headerSaveLabel: { color: c.onPrimary, fontSize: 14, fontWeight: "700" },
    disabled: { opacity: 0.45 },
    memo: {
      minHeight: 120,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.md,
      backgroundColor: c.surface,
      padding: 14,
      fontSize: 16,
      lineHeight: 23,
      color: c.ink,
      textAlignVertical: "top",
    },
    image: { width: "100%", height: 200, borderRadius: radii.md, backgroundColor: c.surfaceAlt },
    removeImage: {
      position: "absolute",
      top: 10,
      right: 10,
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.55)",
    },
    tools: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    tool: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      backgroundColor: c.surface,
    },
    toolLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    note: { fontSize: 13, color: c.sub, lineHeight: 19 },
    formNotes: { gap: 4, padding: 14, borderRadius: radii.sm, backgroundColor: c.surfaceAlt },
    formText: { fontSize: 14, color: c.body, lineHeight: 21 },
    delete: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      minHeight: 44,
    },
    deleteLabel: { fontSize: 14, fontWeight: "700", color: c.danger },
  }),
);
