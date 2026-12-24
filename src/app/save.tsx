import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useShareIntentContext, type ShareIntent } from "expo-share-intent";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { draftTitle } from "@/domain/draft";
import type { Draft, Restaurant, RestaurantList, SaveDraftInput } from "@/domain/models";
import { promptNotificationPermissionAfterSave } from "@/services/notifications/runtime";
import {
  moveAutoAddedList,
  moveToDraft,
  undoRegistration,
} from "@/services/registration/registration";
import {
  appendToDraft,
  intakeShare,
  type ShareIntakeResult,
} from "@/services/registration/shareIntake";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Button } from "@/ui/Button";
import { ViewableImage } from "@/ui/ImageViewer";
import { persistWithRetry } from "@/ui/imagePicker";
import { ListPickerSheet } from "@/ui/ListSwitcher";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { StarRating } from "@/ui/StarRating";
import { colors, radii, themedStyles } from "@/ui/theme";
import { showToast } from "@/ui/Toast";
import { useListContext } from "@/ui/useListContext";

/**
 * 共有シートで受け取った内容の保存と、その結果 (docs/specs/drafts.md D5、docs/specs/save-flow.md)。
 *
 * 受け取った時点で書き込みを終え、この画面は結果と直し方を見せるだけにする。
 * 店として特定できる共有文だけを店舗にし、それ以外は「あとで整理」に入れる。
 */
export default function ShareSaveScreen() {
  const { isReady, hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const queryClient = useQueryClient();
  // 失敗したときに再試行できるよう、受け取った内容を画面側でも持つ。
  const intentRef = useRef<ShareIntent | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [result, setResult] = useState<ShareIntakeResult | null>(null);

  const saveMutation = useSingleMutation<ShareIntakeResult, ShareIntent>({
    mutationFn: async (intent) => {
      const paths = imagePaths(intent);
      setImages(paths);
      const imageUri = paths[0] ? ((await persistWithRetry(paths[0])) ?? undefined) : undefined;
      return intakeShare(localSqliteRepository, {
        text: intent.text,
        webUrl: intent.webUrl,
        files: intent.files,
        imageUri,
      });
    },
    onSuccess: (saved) => {
      setResult(saved);
      // 端末へ保存し終えてから受信済みにする。
      resetShareIntent();
      if (saved.kind === "empty") return;
      refreshRestaurantQueries(queryClient);
      // 下書きだけのときは通知の許可を求めない。
      if (saved.kind === "restaurant") void promptNotificationPermissionAfterSave();
    },
  });

  useEffect(() => {
    if (hasShareIntent && !intentRef.current) {
      intentRef.current = shareIntent;
      saveMutation.mutate(shareIntent);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent]);

  const close = () => {
    resetShareIntent();
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  if (saveMutation.isError) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>保存に失敗しました</Text>
        <Text style={styles.body}>端末の空き容量を確認して、もう一度お試しください。</Text>
        <Button
          label="再試行"
          onPress={() => {
            if (intentRef.current) saveMutation.mutate(intentRef.current);
          }}
        />
        <Button label="閉じる" variant="secondary" onPress={close} />
      </View>
    );
  }
  if (isReady && !hasShareIntent && !result && !saveMutation.isPending) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>共有データがありません</Text>
        <Text style={styles.body}>他のアプリの共有メニューから nomiico を選んでください。</Text>
        <Button label="閉じる" onPress={close} />
      </View>
    );
  }
  if (!result) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.body}>保存しています…</Text>
      </View>
    );
  }

  switch (result.kind) {
    case "empty":
      return (
        <View style={styles.center}>
          <Text style={styles.title}>保存できる内容がありませんでした</Text>
          <Text style={styles.body}>
            文字・URL・画像を受け取れませんでした。画像が開けるか確認して、もう一度共有してください。
          </Text>
          <Button
            label="自分で入力する"
            onPress={() => router.replace("/draft-form" as never)}
          />
          <Button label="閉じる" variant="secondary" onPress={close} />
        </View>
      );
    case "restaurant":
      return (
        <SavedRestaurant
          initial={result.restaurant}
          list={result.list}
          content={result.content}
          images={images}
          onMoved={(draft) => setResult({ kind: "draft", draft })}
          onClose={close}
        />
      );
    case "draft":
      return <SavedDraft key={result.draft.id} initial={result.draft} images={images} onClose={close} />;
    default:
      return <AlreadySaved result={result} onClose={close} />;
  }
}

/** 画像として受け取ったファイルだけ。順序は共有元のまま。 */
function imagePaths(intent: ShareIntent): string[] {
  return (intent.files ?? [])
    .filter((file) => !file.mimeType || file.mimeType.startsWith("image/"))
    .map((file) => file.path);
}

/** 店として保存できたときの画面。行きたい度と保存先をその場で直せる。 */
function SavedRestaurant({
  initial,
  list,
  content,
  images,
  onMoved,
  onClose,
}: {
  initial: Restaurant;
  list: RestaurantList | null;
  content: SaveDraftInput;
  images: string[];
  onMoved: (draft: Draft) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { activeList, autoAddList, isPro } = useListContext();
  const [restaurant, setRestaurant] = useState(initial);
  // 今回の保存で入れたリスト。ここだけを付け替え、ほかの所属には触らない。
  const [savedList, setSavedList] = useState<{ id: string; name: string } | null>(list);
  const [picking, setPicking] = useState(false);
  const { data: inActiveList } = useQuery({
    queryKey: ["restaurants", restaurant.id, "inActiveList", activeList?.id, restaurant.updatedAt],
    queryFn: () => localSqliteRepository.restaurants.isInActiveList(restaurant.id),
    enabled: !!activeList?.smart,
  });

  const updateMutation = useSingleMutation<Restaurant, Partial<Restaurant>>({
    mutationFn: (patch) => localSqliteRepository.restaurants.update(restaurant.id, patch),
    onSuccess: (updated) => {
      setRestaurant(updated);
      refreshRestaurantQueries(queryClient);
    },
    onError: () => showToast("変更できませんでした。もう一度お試しください"),
  });
  const listMutation = useSingleMutation<Restaurant, string | null>({
    mutationFn: (to) =>
      moveAutoAddedList(localSqliteRepository, restaurant.id, savedList?.id ?? null, to),
    onSuccess: (updated, to) => {
      setRestaurant(updated);
      setSavedList(updated.lists.find((item) => item.id === to) ?? null);
      setPicking(false);
      refreshRestaurantQueries(queryClient);
    },
    onError: () => showToast("リストを変更できませんでした。お店は保存されています"),
  });
  const toDraftMutation = useSingleMutation<Draft | null>({
    lockAfterSuccess: true,
    mutationFn: () =>
      moveToDraft(
        localSqliteRepository,
        { restaurant },
        {
          ...content,
          imageUri: restaurant.thumbnailUrl ?? content.imageUri,
          form:
            restaurant.desireLevel !== 3
              ? { version: 1, desireLevel: restaurant.desireLevel }
              : undefined,
        },
      ),
    onSuccess: (draft) => {
      refreshRestaurantQueries(queryClient);
      if (draft) {
        onMoved(draft);
        return;
      }
      toDraftMutation.unlock();
      Alert.alert(
        "あとで整理に移せませんでした",
        "保存したあとに内容が変わっています。お店の編集画面で直してください。",
        [
          { text: "閉じる", style: "cancel" },
          {
            text: "編集する",
            onPress: () =>
              router.replace({ pathname: "/restaurant-form", params: { id: restaurant.id } }),
          },
        ],
      );
    },
    onError: () => showToast("移せませんでした。お店は保存されています"),
  });
  const undoMutation = useSingleMutation<boolean>({
    lockAfterSuccess: true,
    mutationFn: () => undoRegistration(localSqliteRepository, { restaurant }),
    onSuccess: (undone) => {
      refreshRestaurantQueries(queryClient);
      showToast(
        undone ? "保存を取り消しました" : "保存したあとに変更されているため、取り消しませんでした",
      );
      onClose();
    },
    onError: () => showToast("取り消せませんでした"),
  });

  const busy =
    updateMutation.isPending ||
    listMutation.isPending ||
    toDraftMutation.isPending ||
    undoMutation.isPending;

  const changeList = () => {
    if (!isPro) {
      Alert.alert(
        "リストは変更できません",
        "リストの変更は nomiico Pro の機能です。お店はこのまま保存されています。",
      );
      return;
    }
    const movable = autoAddList && autoAddList.id !== savedList?.id;
    Alert.alert("保存先のリスト", savedList ? `いまは「${savedList.name}」です。` : undefined, [
      ...(movable
        ? [
            {
              text: `今のリスト（${autoAddList.name}）に移動`,
              onPress: () => listMutation.mutate(autoAddList.id),
            },
          ]
        : []),
      { text: "ほかのリストを選ぶ", onPress: () => setPicking(true) },
      ...(savedList
        ? [{ text: "リストから外す", onPress: () => listMutation.mutate(null) }]
        : [{ text: "キャンセル", style: "cancel" as const }]),
    ], { cancelable: true });
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>お店を保存しました</Text>
      {!!restaurant.thumbnailUrl && (
        <ViewableImage uri={restaurant.thumbnailUrl} style={styles.image} />
      )}
      <Text style={styles.name}>{restaurant.name}</Text>
      {!!restaurant.address && <Text style={styles.body}>{restaurant.address}</Text>}
      {(savedList || isPro) && (
        <View style={styles.listRow}>
          <Text style={styles.listText}>
            {savedList ? `「${savedList.name}」に追加しました` : "リストには入れていません"}
          </Text>
          <TextButton label="変更" onPress={changeList} disabled={busy} />
        </View>
      )}
      {activeList?.smart && inActiveList === false && (
        <Text style={styles.listText}>
          いま表示中の「{activeList.name}」の条件には合わないため、一覧には出ません
        </Text>
      )}
      <ImageChoices
        images={images}
        disabled={busy}
        onPick={async (uri) => {
          const saved = await persistWithRetry(uri);
          if (saved) updateMutation.mutate({ thumbnailUrl: saved });
        }}
      />
      <View style={styles.desireRow}>
        <Text style={styles.body}>行きたい度</Text>
        <StarRating
          value={restaurant.desireLevel}
          onChange={(desireLevel) => updateMutation.mutate({ desireLevel })}
          symbol="walk"
        />
      </View>
      <Button label="閉じる" onPress={onClose} />
      <Button
        label="詳細を追加する"
        variant="secondary"
        onPress={() =>
          router.replace({ pathname: "/restaurant-form", params: { id: restaurant.id } })
        }
        disabled={busy}
      />
      <View style={styles.links}>
        <TextButton
          label="あとで整理に移す"
          onPress={() => toDraftMutation.mutate()}
          disabled={busy}
        />
        <TextButton label="取り消す" onPress={() => undoMutation.mutate()} disabled={busy} />
      </View>
      <ListPickerSheet
        visible={picking}
        title="保存先のリスト"
        onClose={() => setPicking(false)}
        onPick={(listId) => listMutation.mutate(listId)}
      />
    </ScrollView>
  );
}

/** あとで整理に入れたときの画面。 */
function SavedDraft({
  initial,
  images,
  onClose,
}: {
  initial: Draft;
  images: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const imageMutation = useSingleMutation<Draft, string>({
    mutationFn: (imageUri) =>
      localSqliteRepository.drafts.update(draft.id, { imageUri }, draft.updatedAt),
    onSuccess: (updated) => {
      setDraft(updated);
      refreshRestaurantQueries(queryClient);
    },
    onError: () => showToast("画像を変更できませんでした"),
  });
  const undoMutation = useSingleMutation({
    lockAfterSuccess: true,
    mutationFn: () => localSqliteRepository.drafts.consume(draft.id, draft.updatedAt),
    onSuccess: () => {
      refreshRestaurantQueries(queryClient);
      showToast("保存を取り消しました");
      onClose();
    },
    onError: () => showToast("取り消せませんでした"),
  });
  const busy = imageMutation.isPending || undoMutation.isPending;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>あとで整理に保存しました</Text>
      {!!draft.imageUri && <ViewableImage uri={draft.imageUri} style={styles.image} />}
      <Text style={styles.name}>{draftTitle(draft)}</Text>
      <ImageChoices
        images={images}
        disabled={busy}
        onPick={async (uri) => {
          const saved = await persistWithRetry(uri);
          if (saved) imageMutation.mutate(saved);
        }}
      />
      <Button label="閉じる" onPress={onClose} />
      <Button
        label={draft.imageUri ? "画像を読み取って今すぐ登録" : "今すぐ登録"}
        variant="secondary"
        onPress={() =>
          router.replace({
            pathname: "/restaurant-form",
            params: { draftId: draft.id, ...(draft.imageUri ? { ocr: "1" } : {}) },
          })
        }
        disabled={busy}
      />
      <View style={styles.links}>
        <TextButton
          label="開く"
          onPress={() => router.replace(`/draft-form?id=${draft.id}` as never)}
          disabled={busy}
        />
        <TextButton label="取り消す" onPress={() => undoMutation.mutate()} disabled={busy} />
      </View>
    </ScrollView>
  );
}

/** 同じURLの店・下書きがすでにあるときの画面。勝手に上書きせず、残し方を選んでもらう。 */
function AlreadySaved({
  result,
  onClose,
}: {
  result: Extract<ShareIntakeResult, { kind: "existingRestaurant" | "existingDraft" }>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { extra } = result;
  const keepMutation = useSingleMutation<Draft, "later" | "now">({
    lockAfterSuccess: true,
    mutationFn: () => localSqliteRepository.drafts.create(extra!),
    onSuccess: (draft, when) => {
      refreshRestaurantQueries(queryClient);
      if (when === "now" && result.kind === "existingRestaurant") {
        router.replace(
          `/append-to-restaurant?draftId=${draft.id}&restaurantId=${result.restaurant.id}` as never,
        );
        return;
      }
      showToast("あとで整理に保存しました");
      onClose();
    },
    onError: () => showToast("保存できませんでした。もう一度お試しください"),
  });
  const appendMutation = useSingleMutation({
    lockAfterSuccess: true,
    mutationFn: () =>
      appendToDraft(
        localSqliteRepository,
        (result as Extract<ShareIntakeResult, { kind: "existingDraft" }>).draft,
        extra!,
      ),
    onSuccess: ({ imageKept }) => {
      refreshRestaurantQueries(queryClient);
      showToast(imageKept ? "追記しました。写真は元のままです" : "下書きに追記しました");
      onClose();
    },
    onError: () => showToast("追記できませんでした。もう一度お試しください"),
  });
  const busy = keepMutation.isPending || appendMutation.isPending;
  const isRestaurant = result.kind === "existingRestaurant";

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>
        {isRestaurant ? "すでに保存済みです" : "すでに「あとで整理」にあります"}
      </Text>
      <Text style={styles.name}>
        {isRestaurant ? result.restaurant.name : draftTitle(result.draft)}
      </Text>
      {isRestaurant && result.restaurant.archived && (
        <Text style={styles.body}>このお店はアーカイブ中です。</Text>
      )}
      {extra && (
        <View style={styles.extra}>
          <Text style={styles.body}>まだ保存していない内容があります</Text>
          {!!extra.memo && (
            <Text style={styles.extraMemo} numberOfLines={5}>
              {extra.memo}
            </Text>
          )}
          {!!extra.imageUri && <ViewableImage uri={extra.imageUri} style={styles.image} />}
          {isRestaurant ? (
            <>
              <Button
                label="このお店に追加"
                onPress={() => keepMutation.mutate("now")}
                disabled={busy}
              />
              <Button
                label="追記用に残す"
                variant="secondary"
                onPress={() => keepMutation.mutate("later")}
                disabled={busy}
              />
            </>
          ) : (
            <>
              <Button
                label="この下書きに追記"
                onPress={() => appendMutation.mutate()}
                disabled={busy}
              />
              <Button
                label="別の下書きとして残す"
                variant="secondary"
                onPress={() => keepMutation.mutate("later")}
                disabled={busy}
              />
            </>
          )}
        </View>
      )}
      <Button
        label={isRestaurant ? "お店を開く" : "下書きを開く"}
        variant={extra ? "secondary" : "primary"}
        onPress={() =>
          isRestaurant
            ? router.replace({
                pathname: "/restaurant/[id]",
                params: { id: result.restaurant.id },
              })
            : router.replace(`/draft-form?id=${result.draft.id}` as never)
        }
        disabled={busy}
      />
      <Button
        label={extra ? "追加せずに閉じる" : "閉じる"}
        variant="secondary"
        onPress={onClose}
        disabled={busy}
      />
    </ScrollView>
  );
}

/** 複数の画像を受け取ったとき、使う1枚を選び直す。 */
function ImageChoices({
  images,
  disabled,
  onPick,
}: {
  images: string[];
  disabled: boolean;
  onPick: (uri: string) => Promise<void>;
}) {
  const [selected, setSelected] = useState(images[0]);
  if (images.length < 2) return null;
  return (
    <View style={styles.choices}>
      <Text style={styles.body}>
        {images.length}枚のうち1枚を保存しました。使う画像を選び直せます。
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.choiceRow}>
          {images.map((uri, index) => (
            <Pressable
              key={uri}
              disabled={disabled}
              onPress={() => {
                if (uri === selected) return;
                setSelected(uri);
                void onPick(uri);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: uri === selected }}
              accessibilityLabel={`${index + 1}枚目の画像`}
              style={[styles.choice, uri === selected && { borderColor: colors.primary }]}
            >
              <RestaurantImage
                uri={uri.startsWith("/") ? `file://${uri}` : uri}
                style={styles.choiceImage}
                showLabel={false}
              />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function TextButton({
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
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      style={[styles.textButton, disabled && { opacity: 0.5 }]}
    >
      <Text style={styles.textButtonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    center: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    container: { flexGrow: 1, padding: 20, gap: 14, justifyContent: "center" },
    title: { fontSize: 22, fontWeight: "700", color: c.ink },
    name: { fontSize: 18, fontWeight: "600", color: c.ink },
    body: { fontSize: 14, color: c.body, lineHeight: 21 },
    image: { width: "100%", height: 180, borderRadius: radii.md, backgroundColor: c.surfaceAlt },
    listRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    listText: { flexShrink: 1, fontSize: 14, fontWeight: "700", color: c.primaryDark },
    desireRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    links: { flexDirection: "row", justifyContent: "center", gap: 28 },
    textButton: { minHeight: 44, justifyContent: "center" },
    textButtonLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    extra: {
      gap: 12,
      padding: 14,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    extraMemo: { fontSize: 14, color: c.ink, lineHeight: 21 },
    choices: { gap: 8 },
    choiceRow: { flexDirection: "row", gap: 8 },
    choice: { borderWidth: 3, borderColor: "transparent", borderRadius: 12 },
    choiceImage: { width: 72, height: 72, borderRadius: 9, backgroundColor: c.surfaceAlt },
  }),
);
