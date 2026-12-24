import { Ionicons } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { localSqliteRepository } from "@/data/sqlite";
import { DraftConflictError, hasDraftContent } from "@/domain/draft";
import type { AppPreferences, Draft, Restaurant, SourceType } from "@/domain/models";
import {
  autoFillFromOcr,
  clearOcrFilled,
  type OcrField,
  type OcrFieldValues,
} from "@/domain/ocrAssist";
import { lastEmoji } from "@/domain/emoji";
import {
  applyPreset,
  diffPreset,
  formSectionLabel,
  resolveFormLayout,
  sectionHasValue,
  type FormSectionId,
  type FormSectionMode,
  type PresetKey,
} from "@/domain/formPresets";
import { toPhoto, type RestaurantPhoto } from "@/domain/photos";
import { PRICE_RANGE_OPTIONS } from "@/domain/priceRange";
import {
  draftInputFromForm,
  emptyFormValues,
  formValuesFromDraft,
  formValuesFromRestaurant,
  isFormDirty,
  type RestaurantFormValues,
} from "@/domain/restaurantForm";
import { parseSharedText } from "@/domain/sharedTextParse";
import { extractUrls, tryNormalizeUrl } from "@/domain/urlNormalize";
import { promptNotificationPermissionAfterSave } from "@/services/notifications/runtime";
import { useImageOcr } from "@/services/ocr/useImageOcr";
import {
  findDuplicateCandidates,
  saveRestaurantForm,
  type DuplicateCandidate,
} from "@/services/registration/registration";
import { ValidationError } from "@/services/saveService";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useFormLabels } from "@/state/useFormLabels";
import { usePreferences } from "@/state/usePreferences";
import { useSingleMutation } from "@/state/useSingleMutation";
import { Modal } from "@/ui/AppModal";
import { AppendConfirm } from "@/ui/AppendConfirm";
import { Button } from "@/ui/Button";
import { DuplicateSheet } from "@/ui/DuplicateSheet";
import { KeyboardAvoidingScreen } from "@/ui/KeyboardAvoidingScreen";
import { ListMembershipChips } from "@/ui/ListMembershipChips";
import { OcrPanel } from "@/ui/OcrPanel";
import { PhotosField } from "@/ui/PhotosField";
import { showDraftSavedToast, showRegisteredToast } from "@/ui/registrationActions";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { TemplateSheet } from "@/ui/TemplateSheet";
import { TagSelector, type CreateTagDraft } from "@/ui/TagSelector";
import { showToast } from "@/ui/Toast";
import { RestaurantStatusToggles } from "@/ui/RestaurantStatusToggles";
import { colors, radii, themedStyles } from "@/ui/theme";
import { useTrash } from "@/ui/useTrash";
import { UrlFields } from "@/ui/UrlFields";
import { useDiscardGuard } from "@/ui/useDiscardGuard";
import { useListContext } from "@/ui/useListContext";

/**
 * 手動登録/編集の共通フォーム (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * 店名のみ必須、他は任意(docs/specs/save-flow.md)。
 *
 * - id: 編集。無ければ新規登録
 * - draftId: 「あとで整理」からの登録。確定すると店舗の作成と同時に下書きが消える
 * - ocr=1: 開いたときに画像の文字を読み取る。撮影・画像選択からの新規でも読み取る
 */

/** フォームの値と、テンプレートの項目の対応。 */
const PRESET_KEY_OF: Record<string, PresetKey | undefined> = {
  desireLevel: "desireLevel",
  priceRange: "priceRange",
  memo: "memo",
  genreIds: "genres",
  areaIds: "areas",
  tagIds: "tags",
  listIds: "lists",
};

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

export default function RestaurantFormScreen() {
  const { id, draftId, thumbnailUrl, sourceType, ocr } = useLocalSearchParams<{
    id?: string;
    draftId?: string;
    thumbnailUrl?: string;
    sourceType?: string;
    ocr?: string;
  }>();

  // 店舗詳細・プレビューと同じキーで持つ(詳細でのワンタップ変更が同じキャッシュに入る)。
  // フォームはこの値を初期値に一度だけ使うため、古いキャッシュで初期化しないよう
  // マウント後に取り直した値が来るまで待つ(古い値で保存すると詳細での変更が巻き戻る)。
  const existingQuery = useQuery({
    queryKey: ["restaurants", id],
    queryFn: () => localSqliteRepository.restaurants.findById(id as string),
    enabled: !!id,
    refetchOnMount: "always",
  });
  const draftQuery = useQuery({
    queryKey: ["drafts", draftId],
    queryFn: () => localSqliteRepository.drafts.findById(draftId as string),
    enabled: !!draftId,
    refetchOnMount: "always",
  });
  const labels = useFormLabels();
  const preferences = usePreferences();
  const defaults = preferences?.formDefaults;
  const { autoAddList: activeList, isLoading: listsLoading } = useListContext();

  // 初期値は開いたときの1回だけ作る。開いている間の再取得で入力を巻き戻さない。
  const [initial, setInitial] = useState<FormInitial | null>(null);
  const failed = existingQuery.isError || draftQuery.isError;
  const ready =
    !failed &&
    !!preferences &&
    (!defaults || labels.isReady) &&
    (!id || existingQuery.isFetchedAfterMount) &&
    (!draftId || (draftQuery.isFetchedAfterMount && labels.isReady && !listsLoading));
  if (!initial && ready && !(id && !existingQuery.data) && !(draftId && !draftQuery.data)) {
    // 初期値は新しい登録の空欄だけに入れる。入力途中で残した下書きは、消した項目を復活させない。
    const withDefaults = (values: RestaurantFormValues) =>
      defaults ? applyPreset(values, diffPreset(values, defaults, labels).diffs) : values;
    if (existingQuery.data) {
      setInitial({ values: formValuesFromRestaurant(existingQuery.data), missingLabels: [] });
    } else if (draftQuery.data) {
      const { values, missingLabels } = formValuesFromDraft(
        draftQuery.data,
        labels,
        activeList?.id ?? null,
      );
      setInitial({
        values: draftQuery.data.form ? values : withDefaults(values),
        missingLabels,
        draft: draftQuery.data,
      });
    } else {
      setInitial({
        values: withDefaults(
          emptyFormValues({ photos: thumbnailUrl ? [toPhoto(thumbnailUrl)] : [] }),
        ),
        missingLabels: [],
      });
    }
  }

  if (initial) {
    return (
      <RestaurantFormBody
        id={id}
        initial={initial}
        sourceType={sourceType === "screenshot" ? "screenshot" : undefined}
        autoOcr={ocr === "1" || (!id && !draftId && !!thumbnailUrl)}
      />
    );
  }
  if (failed) {
    return (
      <View style={styles.loading}>
        <Text style={styles.hint}>読み込めませんでした。</Text>
        <Button
          label="再試行"
          variant="secondary"
          onPress={() => {
            if (id) void existingQuery.refetch();
            if (draftId) void draftQuery.refetch();
          }}
        />
      </View>
    );
  }
  if (ready) {
    return (
      <View style={styles.loading}>
        <Text style={styles.hint}>
          {draftId
            ? "この下書きはすでに登録または削除されています。"
            : "お店が見つかりませんでした。"}
        </Text>
        <Button label="閉じる" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  return (
    <View style={styles.loading}>
      <ActivityIndicator />
    </View>
  );
}

interface FormInitial {
  values: RestaurantFormValues;
  draft?: Draft;
  missingLabels: string[];
}

function RestaurantFormBody({
  id,
  initial,
  sourceType,
  autoOcr,
}: {
  id?: string;
  initial: FormInitial;
  sourceType?: SourceType;
  autoOcr: boolean;
}) {
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const nameRef = useRef<TextInput>(null);
  const addressRef = useRef<TextInput>(null);
  const urlRef = useRef<TextInput>(null);

  const [values, setValues] = useState(initial.values);
  // 比較の基準。画像を選んで開いた新規では、その画像も「入力済み」として扱う。
  const [baseline, setBaseline] = useState(() =>
    id || initial.draft ? initial.values : { ...initial.values, photos: [] },
  );
  const draft = initial.draft;
  // 「保存して次を登録」で入力欄を作り直すための番号。
  const [round, setRound] = useState(0);
  // 本人が触った項目。空に戻しても、テンプレートで勝手に埋め直さない。
  const [touched, setTouched] = useState<ReadonlySet<PresetKey>>(new Set());
  const touch = (keys: string[]) =>
    setTouched((current) => new Set([...current, ...keys.flatMap((key) => PRESET_KEY_OF[key] ?? [])]));
  const set = (patch: Partial<RestaurantFormValues>) => {
    touch(Object.keys(patch));
    setValues((current) => ({ ...current, ...patch }));
  };
  const toggle = (key: "genreIds" | "areaIds" | "tagIds", labelId: string) => {
    touch([key]);
    setValues((current) => ({
      ...current,
      [key]: current[key].includes(labelId)
        ? current[key].filter((item) => item !== labelId)
        : [...current[key], labelId],
    }));
  };

  const labels = useFormLabels();
  const preferences = usePreferences();
  const recentTagIds = preferences?.recentTagIds;
  const layout = resolveFormLayout(preferences?.formLayout);
  const [showAll, setShowAll] = useState(false);
  const [showFolded, setShowFolded] = useState(false);
  const [choosingTemplate, setChoosingTemplate] = useState(false);
  // 所属リスト(docs/specs/lists.md #新規保存時)。null = まだ触っていない。新規は、いま選んでいる
  // リストを初期チェックにする(読み込みが後から来ても反映されるよう、触るまでは導出値で持つ)。
  const { fixedLists: lists, autoAddList: activeList, isPro } = useListContext();
  const selectedListIds = values.listIds ?? (activeList ? [activeList.id] : []);

  const sceneTags = labels.tags
    .filter((tag) => tag.category === "situation")
    .sort((a, b) => sceneOrder(a.name) - sceneOrder(b.name));
  const generalTags = labels.tags.filter((tag) => tag.category !== "situation").sort(byName);

  // --- 画像の文字認識 (docs/specs/screenshot-ocr.md) ---
  const [ocrFilled, setOcrFilled] = useState<Partial<OcrFieldValues>>({});
  const touchedRef = useRef<Set<OcrField>>(new Set());
  // 文字を読むのは、最初に入れた写真。表紙や順番を変えても読み直さない。
  const [ocrUri, setOcrUri] = useState<string | undefined>(initial.values.photos[0]?.uri);
  const ocr = useImageOcr(ocrUri, {
    auto: autoOcr,
    onResult: (candidates) => {
      const result = autoFillFromOcr(values, touchedRef.current, candidates);
      setOcrFilled((current) => ({ ...current, ...result.filled }));
      set(result.values);
    },
  });
  const typeOcrField = (field: OcrField, value: string) => {
    touchedRef.current.add(field);
    set({ [field]: value });
  };
  const changePhotos = (update: (photos: RestaurantPhoto[]) => RestaurantPhoto[]) => {
    const photos = update(values.photos);
    if (photos.some((photo) => photo.uri === ocrUri)) {
      setValues((current) => ({ ...current, photos: update(current.photos) }));
      return;
    }
    setValues((current) => ({
      ...current,
      ...clearOcrFilled(current, ocrFilled),
      photos: update(current.photos),
    }));
    setOcrFilled({});
    setOcrUri(photos[0]?.uri);
  };

  // --- 保存 ---
  const draftInput = () =>
    draftInputFromForm(
      {
        ...values,
        // 触っていないリストは「保存時に選んでいたリスト」としてだけ残す。
        listIds: values.listIds === baseline.listIds && !draft?.form?.lists ? null : values.listIds,
      },
      labels,
      { sourceType: draft?.sourceType ?? sourceType, listId: draft ? draft.listId : activeList?.id },
    );

  const saveDraftMutation = useSingleMutation<Draft>({
    lockAfterSuccess: true,
    mutationFn: () =>
      draft
        ? localSqliteRepository.drafts.update(draft.id, draftInput(), draft.updatedAt)
        : localSqliteRepository.drafts.create(draftInput()),
    onSuccess: (saved) => {
      ocr.cancel();
      refreshRestaurantQueries(queryClient);
      leave(() => {
        router.back();
        showDraftSavedToast(queryClient, saved, { created: !draft });
      });
    },
    onError: (error) => showSaveError(error),
  });

  const dirty = isFormDirty(values, baseline);
  const leave = useDiscardGuard({
    dirty,
    onSaveDraft:
      !id && hasDraftContent(draftInput()) ? () => saveDraftMutation.mutate() : undefined,
  });

  // 写真選びや地図へ移っている間に OS が終了させても、入力を失わない (PERF09)。
  const snapshot = useRef<() => AppPreferences["unsavedForm"]>(() => undefined);
  useEffect(() => {
    snapshot.current = () => {
      const input = !id && dirty ? draftInput() : undefined;
      return input && hasDraftContent(input) ? { draftId: draft?.id, input } : undefined;
    };
  });
  useEffect(() => {
    let kept = false;
    const keep = (unsaved: AppPreferences["unsavedForm"]) => {
      // 自分が残した控えだけを消す。前回の起動の控えは、回収されるまで触らない。
      if (!unsaved && !kept) return;
      kept = !!unsaved;
      localSqliteRepository.settings.setPreference("unsavedForm", unsaved).catch(() => {});
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "inactive") keep(state === "background" ? snapshot.current() : undefined);
    });
    return () => {
      subscription.remove();
      // 保存か破棄で閉じたあとに、控えを残さない。
      keep(undefined);
    };
  }, []);

  const [duplicates, setDuplicates] = useState<{
    candidates: DuplicateCandidate[];
    next: boolean;
  } | null>(null);
  const [appendTarget, setAppendTarget] = useState<Restaurant | null>(null);

  type SaveResult = { duplicates: DuplicateCandidate[] } | { restaurant: Restaurant };
  const saveMutation = useSingleMutation<SaveResult, { next: boolean; skipCheck?: boolean }>({
    lockAfterSuccess: true,
    mutationFn: async ({ skipCheck }) => {
      if (!id && !skipCheck && values.name.trim()) {
        const found = await findDuplicateCandidates(localSqliteRepository, values);
        if (found.length > 0) return { duplicates: found };
      }
      // 編集で所属を書き換えるのは Pro のときだけ(Pro でなくなっても既存の所属は保つ)。
      // 新規で Pro でないときは、いま選んでいるリストへの自動追加だけを行う。
      const listIds = isPro
        ? selectedListIds
        : id
          ? undefined
          : selectedListIds.filter((listId) => listId === activeList?.id);
      return {
        restaurant: await saveRestaurantForm(localSqliteRepository, {
          id,
          values,
          listIds,
          sourceType: draft?.sourceType ?? sourceType,
          draft,
        }),
      };
    },
    onSuccess: (result, { next }) => {
      if ("duplicates" in result) {
        saveMutation.unlock();
        setDuplicates({ candidates: result.duplicates, next });
        return;
      }
      ocr.cancel();
      refreshRestaurantQueries(queryClient);
      const receipt = { restaurant: result.restaurant, draft };
      if (next) {
        startNext();
        void showRegisteredToast(queryClient, receipt, "保存しました。続けて登録できます");
        return;
      }
      leave(() => {
        router.back();
        if (id) {
          showToast("変更を保存しました");
          return;
        }
        void showRegisteredToast(queryClient, receipt);
        // 新規保存できた後にだけ、文脈付きで通知許可を尋ねる(docs/specs/resurfacing.md)。
        void promptNotificationPermissionAfterSave();
      });
    },
    onError: (error) => showSaveError(error),
  });

  const showSaveError = (error: Error) => {
    if (error instanceof ValidationError) {
      Alert.alert("入力エラー", error.message);
      return;
    }
    Alert.alert(
      "保存に失敗しました",
      error instanceof DraftConflictError
        ? error.message
        : "入力した内容は残っています。しばらくしてからもう一度お試しください。",
    );
  };

  /** 続けて登録する(A6)。いまのリスト以外は既定値に戻す。 */
  const startNext = () => {
    // 前のお店の内容は残さず、初期値だけを入れ直す。
    const empty = emptyFormValues();
    const defaults = preferences?.formDefaults;
    if (defaults) Object.assign(empty, applyPreset(empty, diffPreset(empty, defaults, labels).diffs));
    setTouched(new Set());
    setOcrUri(undefined);
    setValues(empty);
    setBaseline(empty);
    setOcrFilled({});
    touchedRef.current = new Set();
    setRound((current) => current + 1);
    saveMutation.unlock();
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    nameRef.current?.focus();
  };

  const submit = (next = false) => {
    // 店名が分からないまま行き止まりにせず、あとで整理に残せることを伝える。
    if (!id && !values.name.trim() && hasDraftContent(draftInput())) {
      Alert.alert(
        "店名がまだ入力されていません",
        "店名が分からないときは、あとで整理に保存できます。",
        [
          { text: "入力に戻る", style: "cancel", onPress: () => nameRef.current?.focus() },
          { text: "あとで整理に保存", onPress: () => saveDraftMutation.mutate() },
        ],
      );
      return;
    }
    saveMutation.mutate({ next });
  };

  const paste = async () => {
    const text = (await Clipboard.getStringAsync().catch(() => "")).trim();
    if (!text) {
      Alert.alert("貼り付けられる文字がありません", "お店の情報をコピーしてからお試しください。");
      return;
    }
    const parsed = parseSharedText(text);
    // 長い1行目は投稿文のことが多い。店名にはせず、メモに残す。
    const name = parsed.name && parsed.name.length <= 40 ? parsed.name : undefined;
    setValues((current) => {
      const known = new Set(current.urls.map((url) => tryNormalizeUrl(url)));
      const added = extractUrls(text).filter((url) => !known.has(tryNormalizeUrl(url)));
      const urls = [...current.urls.filter((url) => url.trim()), ...added];
      return {
        ...current,
        name: current.name || (name ?? ""),
        address: current.address || (parsed.address ?? ""),
        phone: current.phone || (parsed.phone ?? ""),
        urls: urls.length > 0 ? urls : [""],
        memo: current.memo || (name ? "" : (parsed.name ?? "")),
      };
    });
    touchedRef.current = new Set(["name", "address"]);
  };

  // --- ラベルの作成 ---
  const createLabel = <T extends { id: string }>(
    key: "genreIds" | "areaIds" | "tagIds",
    label: string,
    create: (draftLabel: CreateTagDraft) => Promise<T>,
  ) =>
    async (draftLabel: CreateTagDraft): Promise<T | null> => {
      setCreating(true);
      try {
        const created = await create(draftLabel);
        setValues((current) => ({
          ...current,
          [key]: [...new Set([...current[key], created.id])],
        }));
        refreshRestaurantQueries(queryClient);
        return created;
      } catch {
        Alert.alert(`${label}を追加できませんでした`, `同じ名前の${label}がないか確認してください。`);
        return null;
      } finally {
        setCreating(false);
      }
    };
  const [creating, setCreating] = useState(false);
  const createGenre = createLabel("genreIds", "ジャンル", (item) =>
    localSqliteRepository.genres.createGenre(item.name, item.icon, item.color),
  );
  const createArea = createLabel("areaIds", "エリア", (item) =>
    localSqliteRepository.areas.createArea(item.name, item.icon, item.color),
  );
  const createTag = createLabel("tagIds", "タグ", (item) =>
    localSqliteRepository.tags.createTag(item.name, "custom", item.icon, item.color),
  );

  const trash = useTrash();

  const confirmDelete = () =>
    void trash.confirm({
      kind: "restaurants",
      ids: [id!],
      name: initial.values.name,
      // フォーム(モーダル)と背後の店舗詳細をまとめて畳み、一覧まで戻る。
      onDone: () => leave(() => router.dismissAll()),
    }    );

  const saving =
    saveMutation.isPending || saveDraftMutation.isPending || trash.isPending || creating;

  const sections: Record<FormSectionId, ReactNode> = {
    photos: (
    <View style={styles.field}>
      <Text style={styles.label}>
        写真 <Text style={styles.optional}>任意・複数登録可</Text>
      </Text>
      <PhotosField photos={values.photos} onChange={changePhotos} />
      {!!ocrUri && (
        <OcrPanel
          state={ocr.state}
          filled={ocrFilled}
          current={values}
          onStart={ocr.start}
          onPick={typeOcrField}
        />
      )}
    </View>
    ),
    name: (
    <View style={styles.field}>
      <Text style={styles.label}>店名</Text>
      <TextInput
        ref={nameRef}
        style={styles.input}
        value={values.name}
        onChangeText={(name) => typeOcrField("name", name)}
        placeholder="例: 大衆酒場 ことぶき"
        placeholderTextColor={colors.faint}
        accessibilityLabel="店名"
        // 画像を見ながら始める登録では、キーボードで画像と候補を隠さない。
        autoFocus={!id && !draft && values.photos.length === 0}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => addressRef.current?.focus()}
      />
    </View>
    ),
    nickname: (
      <View style={styles.field}>
        <Text style={styles.label}>
          愛称・絵文字 <Text style={styles.optional}>任意・自分の一覧だけに出ます</Text>
        </Text>
        <View style={styles.nickname}>
          <TextInput
            style={[styles.input, styles.emoji]}
            value={values.emoji}
            onChangeText={(text) => set({ emoji: lastEmoji(text) })}
            placeholder="🍜"
            placeholderTextColor={colors.faint}
            accessibilityLabel="絵文字"
          />
          <TextInput
            style={[styles.input, styles.flex]}
            value={values.nickname}
            onChangeText={(nickname) => set({ nickname })}
            placeholder="例: いつもの角の店"
            placeholderTextColor={colors.faint}
            accessibilityLabel="愛称"
          />
        </View>
        <Text style={styles.hint}>
          絵文字は、写真がないときに一覧で使います。共有・地図・手渡しには正式な店名だけを使います。
        </Text>
      </View>
    ),
    address: (
    <View style={styles.field}>
      <Text style={styles.label}>
        住所 <Text style={styles.optional}>任意</Text>
      </Text>
      <TextInput
        ref={addressRef}
        style={styles.input}
        value={values.address}
        onChangeText={(address) => typeOcrField("address", address)}
        placeholder="例: 東京都新宿区西新宿1-2-3"
        placeholderTextColor={colors.faint}
        accessibilityLabel="住所"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => urlRef.current?.focus()}
      />
    </View>
    ),
    urls: (
    <View style={styles.field}>
      <Text style={styles.label}>
        URL <Text style={styles.optional}>任意・複数登録可。空欄は保存時に除きます</Text>
      </Text>
      <UrlFields
        ref={urlRef}
        urls={values.urls}
        onChange={(urls) => set({ urls })}
        labels={values.urlLabels}
        onChangeLabels={(urlLabels) => set({ urlLabels })}
      />
    </View>
    ),
    phone: (
    <View style={styles.field}>
      <Text style={styles.label}>
        電話番号 <Text style={styles.optional}>任意</Text>
      </Text>
      <TextInput
        style={styles.input}
        value={values.phone}
        onChangeText={(phone) => set({ phone })}
        placeholder="例: 03-1234-5678"
        placeholderTextColor={colors.faint}
        accessibilityLabel="電話番号"
        keyboardType="phone-pad"
      />
    </View>
    ),
    desireLevel: (
    <View style={styles.field}>
      <Text style={styles.label}>行きたい度</Text>
      <StarRating
        value={values.desireLevel}
        onChange={(desireLevel) => set({ desireLevel })}
        symbol="walk"
      />
    </View>
    ),
    personalRating: (
    <View style={styles.field}>
      <Text style={styles.label}>
        個人的評価 <Text style={styles.optional}>自分にとっての総合点。同じ星をタップで解除</Text>
      </Text>
      <StarRating
        value={values.personalRating}
        onChange={(personalRating) => set({ personalRating })}
        allowClear
      />
    </View>
    ),
    status: (
    <View style={styles.field}>
      <RestaurantStatusToggles
        value={values}
        onToggle={(key) => setValues((current) => ({ ...current, [key]: !current[key] }))}
      />
    </View>
    ),
    genres: (
    <View style={styles.field}>
      <Text style={styles.label}>
        ジャンル <Text style={styles.optional}>任意・複数選択可</Text>
      </Text>
      <TagSelector
        tags={labels.genres.slice().sort(byName)}
        selectedIds={values.genreIds}
        onToggle={(labelId) => toggle("genreIds", labelId)}
        onCreate={createGenre}
        creating={creating}
        placeholder="ジャンルを検索、なければ新規作成"
      />
    </View>
    ),
    areas: (
    <View style={styles.field}>
      <Text style={styles.label}>
        エリア <Text style={styles.optional}>任意・複数選択可</Text>
      </Text>
      <TagSelector
        tags={labels.areas.slice().sort(byName)}
        selectedIds={values.areaIds}
        onToggle={(labelId) => toggle("areaIds", labelId)}
        onCreate={createArea}
        creating={creating}
        placeholder="エリアを検索、なければ新規作成"
      />
    </View>
    ),
    budget: (
    <View style={styles.field}>
      <Text style={styles.label}>
        予算 <Text style={styles.optional}>任意・1人あたりの目安</Text>
      </Text>
      <View style={styles.chips}>
        {PRICE_RANGE_OPTIONS.map((option) => {
          const selected = values.priceRange === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => set({ priceRange: selected ? "" : option.value })}
              style={[styles.chip, selected && styles.chipOn]}
            >
              <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
    ),
    scenes: sceneTags.length > 0 && (
          <View style={styles.field}>
            <Text style={styles.label}>
              シーン <Text style={styles.optional}>複数選択可</Text>
            </Text>
            <View style={styles.chips}>
              {sceneTags.map((tag) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  selected={values.tagIds.includes(tag.id)}
                  onPress={() => toggle("tagIds", tag.id)}
                />
              ))}
            </View>
          </View>
        ),
    memo: (
    <View style={styles.field}>
      <Text style={styles.label}>
        メモ <Text style={styles.optional}>任意</Text>
      </Text>
      <TextInput
        style={[styles.input, styles.memo]}
        value={values.memo}
        onChangeText={(memo) => set({ memo })}
        placeholder="おすすめメニュー、誰に教えてもらったかなど"
        placeholderTextColor={colors.faint}
        accessibilityLabel="メモ"
        multiline
      />
    </View>
    ),
    tags: (
    <View style={styles.field}>
      <Text style={styles.label}>
        タグ <Text style={styles.optional}>任意・複数選択可</Text>
      </Text>
      <TagSelector
        tags={generalTags}
        selectedIds={values.tagIds}
        onToggle={(labelId) => toggle("tagIds", labelId)}
        onCreate={createTag}
        creating={creating}
        recentIds={recentTagIds}
      />
    </View>
    ),
    lists: ((isPro && lists.length > 0) || selectedListIds.length > 0) && (
          <View style={styles.field}>
            <Text style={styles.label}>
              リスト <Text style={styles.optional}>任意・複数選択可</Text>
            </Text>
            <ListMembershipChips
              lists={lists}
              selectedIds={selectedListIds}
              editable={isPro}
              onToggle={(listId) =>
                set({
                  listIds: selectedListIds.includes(listId)
                    ? selectedListIds.filter((existing) => existing !== listId)
                    : [...selectedListIds, listId],
                })
              }
            />
          </View>
        ),
  };
  const sceneIds = new Set(sceneTags.map((tag) => tag.id));
  const filled = (ids: FormSectionId[]) => ids.filter((id) => sectionHasValue(id, values, sceneIds));
  const inMode = (mode: FormSectionMode) =>
    layout.filter((section) => section.mode === mode).map((section) => section.id);
  const [folded, hidden] = [inMode("folded"), inMode("hidden")];
  const visible = showAll ? layout.map((section) => section.id) : inMode("open");
  const renderSection = (id: FormSectionId) => <Fragment key={id}>{sections[id]}</Fragment>;

  return (
    <KeyboardAvoidingScreen style={styles.flex}>
      {/* フォームが長いため、スクロール位置に関わらず保存できるヘッダボタンを置く。 */}
      <Stack.Screen
        options={{
          title: id ? "お店を編集" : "お店を登録",
          headerRight: () => (
            <Pressable
              onPress={() => submit()}
              disabled={saving}
              hitSlop={8}
              style={[styles.headerSave, saving && styles.headerSaveDisabled]}
              accessibilityRole="button"
            >
              <Text style={styles.headerSaveLabel}>保存</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        key={round}
        ref={scrollRef}
        contentContainerStyle={[styles.container, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {draft && (
          <Text style={styles.hint}>
            保存すると「あとで整理」から消え、お店として登録されます。
            {draft.listName && !values.listIds?.length
              ? `\n「${draft.listName}」は選択中のリストではないため、自動では追加しません。`
              : ""}
          </Text>
        )}
        {initial.missingLabels.length > 0 && round === 0 && (
          <Text style={styles.notice}>
            削除された項目を外しました：{initial.missingLabels.join("、")}
          </Text>
        )}
        {!id && !draft && (
          <Pressable style={styles.paste} onPress={paste} accessibilityRole="button">
            <Ionicons name="clipboard-outline" size={18} color={colors.primary} />
            <Text style={styles.pasteLabel}>コピーしたお店の情報を貼り付け</Text>
          </Pressable>
        )}

        {!id && (preferences?.formTemplates?.length ?? 0) > 0 && (
          <Button
            label="テンプレートを使う"
            icon="copy-outline"
            variant="secondary"
            onPress={() => setChoosingTemplate(true)}
          />
        )}

        {visible.map(renderSection)}
        {!showAll && folded.length > 0 && (
          <Pressable
            style={styles.fold}
            onPress={() => setShowFolded((current) => !current)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showFolded }}
          >
            <Ionicons
              name={showFolded ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.primary}
            />
            <Text style={[styles.pasteLabel, styles.flex]}>
              詳しい項目{filled(folded).length > 0 ? `（入力あり: ${filled(folded).map(formSectionLabel).join("、")}）` : ""}
            </Text>
          </Pressable>
        )}
        {!showAll && showFolded && folded.map(renderSection)}
        {!showAll && hidden.length > 0 && (
          <Pressable
            style={styles.fold}
            onPress={() => setShowAll(true)}
            accessibilityRole="button"
          >
            <Ionicons name="eye-outline" size={18} color={colors.primary} />
            <Text style={[styles.pasteLabel, styles.flex]}>
              すべて表示
              {filled(hidden).length > 0
                ? `（非表示の項目に入力あり: ${filled(hidden).map(formSectionLabel).join("、")}）`
                : ""}
            </Text>
          </Pressable>
        )}

        <Text style={styles.hint}>
          エリア・ジャンル・予算は後からでもOK。まず保存して、決めるとき・行ったときに育てましょう。
        </Text>
        <Text style={styles.hint}>
          ジャンル・エリア・タグの名前変更や削除は、設定 →「ラベルの整理」からまとめてできます。
        </Text>

        <Button
          label={id ? "変更を保存" : "このお店を保存"}
          icon="checkmark"
          onPress={() => submit()}
          disabled={saving}
        />
        {!id && (
          <View style={styles.subActions}>
            {!draft && (
              <SubAction
                icon="add-circle-outline"
                label="保存して次を登録"
                onPress={() => submit(true)}
                disabled={saving}
              />
            )}
            <SubAction
              icon="file-tray-outline"
              label="あとで整理に保存"
              onPress={() => {
                if (!hasDraftContent(draftInput())) {
                  Alert.alert("まだ何も入力されていません", "メモ・画像・URL・店名のどれかを入れてください。");
                  return;
                }
                saveDraftMutation.mutate();
              }}
              disabled={saving}
            />
          </View>
        )}

        {!!id && (
          <Pressable
            style={styles.deleteLink}
            onPress={confirmDelete}
            disabled={saving}
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={styles.deleteLabel}>このお店を削除</Text>
          </Pressable>
        )}
      </ScrollView>

      {choosingTemplate && (
        <TemplateSheet
          templates={preferences?.formTemplates ?? []}
          values={values}
          labels={labels}
          touched={touched}
          onApply={(next) => {
            setValues(next);
            setChoosingTemplate(false);
          }}
          onClose={() => setChoosingTemplate(false)}
        />
      )}
      {duplicates && (
        <DuplicateSheet
          candidates={duplicates.candidates}
          onAppend={(restaurant) => {
            setDuplicates(null);
            setAppendTarget(restaurant);
          }}
          onSaveAnyway={() => {
            const { next } = duplicates;
            setDuplicates(null);
            saveMutation.mutate({ next, skipCheck: true });
          }}
          onClose={() => setDuplicates(null)}
        />
      )}
      <Modal
        visible={appendTarget !== null}
        animationType="slide"
        onRequestClose={() => setAppendTarget(null)}
      >
        <View style={[styles.appendScreen, { paddingTop: insets.top }]}>
          <View style={styles.appendHeader}>
            <Text style={styles.appendTitle}>登録済みのお店に追加</Text>
            <Pressable onPress={() => setAppendTarget(null)} hitSlop={10} accessibilityRole="button">
              <Text style={styles.pasteLabel}>戻る</Text>
            </Pressable>
          </View>
          {appendTarget && (
            <AppendConfirm
              target={appendTarget}
              source={values}
              labels={labels}
              draft={draft}
              onDone={(restaurant) => {
                ocr.cancel();
                setAppendTarget(null);
                leave(() => {
                  router.back();
                  showToast(`「${restaurant.name}」に追加しました`, [
                    {
                      label: "開く",
                      onPress: () =>
                        router.push({ pathname: "/restaurant/[id]", params: { id: restaurant.id } }),
                    },
                  ]);
                });
              }}
            />
          )}
        </View>
      </Modal>
    </KeyboardAvoidingScreen>
  );
}

function SubAction({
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
      style={[styles.subAction, disabled && styles.headerSaveDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={17} color={colors.primary} />
      <Text style={styles.subActionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 20 },
    flex: { flex: 1 },
    container: { padding: 20, gap: 18 },
    field: { gap: 8 },
    label: { fontSize: 14, fontWeight: "600", color: c.body },
    optional: { fontSize: 12, color: c.faint, fontWeight: "400" },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    nickname: { flexDirection: "row", gap: 8 },
    emoji: { width: 64, textAlign: "center", paddingHorizontal: 4 },
    fold: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
    memo: { minHeight: 88, textAlignVertical: "top" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 8,
      backgroundColor: c.surface,
    },
    chipOn: { backgroundColor: c.primary, borderColor: c.primary },
    chipLabel: { fontSize: 13, color: c.body },
    chipLabelOn: { color: c.onPrimary, fontWeight: "600" },
    hint: { fontSize: 12, color: c.faint, lineHeight: 18 },
    notice: { fontSize: 13, color: c.goldDeep, lineHeight: 19 },
    paste: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: 48,
      paddingHorizontal: 12,
      borderRadius: radii.sm,
      backgroundColor: c.primarySoft,
    },
    pasteLabel: { flexShrink: 1, fontSize: 14, fontWeight: "700", color: c.primary },
    subActions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 },
    subAction: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: 44,
      paddingHorizontal: 12,
    },
    subActionLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    appendScreen: { flex: 1, backgroundColor: c.background },
    appendHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingVertical: 14,
    },
    appendTitle: { fontSize: 17, fontWeight: "800", color: c.ink },
    deleteLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 8,
    },
    deleteLabel: { fontSize: 14, fontWeight: "600", color: c.danger },
    headerSave: {
      backgroundColor: c.primary,
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 999,
    },
    headerSaveDisabled: { opacity: 0.5 },
    headerSaveLabel: { fontSize: 14, fontWeight: "700", color: c.onPrimary },
  }),
);

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, "ja");
}
