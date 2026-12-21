import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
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

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, SourceType, Tag } from "@/domain/models";
import { PRICE_RANGE_OPTIONS } from "@/domain/priceRange";
import { handleLimitReached } from "@/services/entitlement/upsell";
import { promptNotificationPermissionAfterSave } from "@/services/notifications/runtime";
import { ValidationError, saveManual, updateManual } from "@/services/saveService";
import { refreshVisitQueries } from "@/state/visitQueries";
import { Button } from "@/ui/Button";
import { ImagePickerField } from "@/ui/ImagePickerField";
import { StarRating } from "@/ui/StarRating";
import { TagChip } from "@/ui/TagChip";
import { TagSelector, type CreateTagDraft } from "@/ui/TagSelector";
import { ToggleBadge } from "@/ui/ToggleBadge";
import { colors, radii, themedStyles } from "@/ui/theme";

/**
 * 手動登録/編集の共通フォーム (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * 保存タブの「＋」、保存完了画面の「詳細を追加する」、店舗詳細の「編集」から共通で開く。
 * 店名のみ必須、他は任意(docs/specs/save-flow.md)。idクエリがあれば編集、無ければ新規登録。
 */

const SCENE_TAG_ORDER = ["商談", "デート", "友人", "家族", "記念日", "宴会", "一人で"];

export default function RestaurantFormScreen() {
  const { id, thumbnailUrl, sourceType } = useLocalSearchParams<{
    id?: string;
    thumbnailUrl?: string;
    sourceType?: string;
  }>();

  const existingQuery = useQuery({
    queryKey: ["restaurant", id],
    queryFn: () => localSqliteRepository.restaurants.findById(id as string),
    enabled: !!id,
  });

  if (id && existingQuery.isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );
  }

  // idありでexistingが見つからない(削除済み等)場合も新規入力として続行する。
  return (
    <RestaurantFormBody
      id={id}
      initial={existingQuery.data ?? null}
      draftThumbnailUrl={thumbnailUrl}
      draftSourceType={sourceType === "screenshot" ? "screenshot" : undefined}
    />
  );
}

function RestaurantFormBody({
  id,
  initial,
  draftThumbnailUrl,
  draftSourceType,
}: {
  id?: string;
  initial: Restaurant | null;
  draftThumbnailUrl?: string;
  draftSourceType?: SourceType;
}) {
  const queryClient = useQueryClient();

  const [name, setName] = useState(initial?.name ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  // URL欄(複数可)。表示上は1つのリストで、保存時に空欄を除いて先頭がsourceUrlになる。
  const [urls, setUrls] = useState<string[]>(() => {
    const existing = [initial?.sourceUrl, ...(initial?.extraUrls ?? [])].filter(
      (url): url is string => !!url,
    );
    return existing.length > 0 ? existing : [""];
  });
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(
    initial?.thumbnailUrl ?? draftThumbnailUrl,
  );
  const [desireLevel, setDesireLevel] = useState(initial?.desireLevel ?? 3);
  const [favoriteLevel, setFavoriteLevel] = useState(initial?.favoriteLevel ?? 0);
  const [personalRating, setPersonalRating] = useState(initial?.personalRating ?? 0);
  const [hallOfFame, setHallOfFame] = useState(initial?.hallOfFame ?? false);
  const [visited, setVisited] = useState(initial?.visited ?? false);
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [selectedGenreIds, setSelectedGenreIds] = useState(
    () => initial?.genres.map((g) => g.id) ?? [],
  );
  const [selectedAreaIds, setSelectedAreaIds] = useState(
    () => initial?.areas.map((a) => a.id) ?? [],
  );
  const [priceRange, setPriceRange] = useState(initial?.priceRange ?? "");
  const [selectedSceneTagIds, setSelectedSceneTagIds] = useState(
    () => initial?.tags.filter((tag) => tag.category === "situation").map((tag) => tag.id) ?? [],
  );
  const [selectedTagIds, setSelectedTagIds] = useState(
    () => initial?.tags.filter((tag) => tag.category !== "situation").map((tag) => tag.id) ?? [],
  );

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const sceneTags = (tags ?? [])
    .filter((tag) => tag.category === "situation")
    .sort((a, b) => sceneOrder(a.name) - sceneOrder(b.name));
  const generalTags = (tags ?? [])
    .filter((tag) => tag.category !== "situation")
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));

  const { data: genres } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areas } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
  const genreList = (genres ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "ja"));
  const areaList = (areas ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "ja"));

  const createGenreMutation = useMutation({
    mutationFn: (draft: CreateTagDraft) =>
      localSqliteRepository.genres.createGenre(draft.name, draft.icon, draft.color),
    onSuccess: (genre) => {
      setSelectedGenreIds((current) => uniqueIds([...current, genre.id]));
      queryClient.invalidateQueries({ queryKey: ["genres"] });
    },
  });

  const createGenre = async (draft: CreateTagDraft) => {
    try {
      return await createGenreMutation.mutateAsync(draft);
    } catch (error) {
      if (handleLimitReached(error)) return null;
      Alert.alert("ジャンルを追加できませんでした", "同じ名前のジャンルがないか確認してください。");
      return null;
    }
  };

  const createAreaMutation = useMutation({
    mutationFn: (draft: CreateTagDraft) =>
      localSqliteRepository.areas.createArea(draft.name, draft.icon, draft.color),
    onSuccess: (area) => {
      setSelectedAreaIds((current) => uniqueIds([...current, area.id]));
      queryClient.invalidateQueries({ queryKey: ["areas"] });
    },
  });

  const createArea = async (draft: CreateTagDraft) => {
    try {
      return await createAreaMutation.mutateAsync(draft);
    } catch (error) {
      if (handleLimitReached(error)) return null;
      Alert.alert("エリアを追加できませんでした", "同じ名前のエリアがないか確認してください。");
      return null;
    }
  };

  const createTagMutation = useMutation({
    mutationFn: (draft: CreateTagDraft) =>
      localSqliteRepository.tags.createTag(draft.name, "custom", draft.icon, draft.color),
    onSuccess: (tag) => {
      setSelectedTagIds((current) => uniqueIds([...current, tag.id]));
      queryClient.invalidateQueries({ queryKey: ["tags"] });
    },
  });

  const createTag = async (draft: CreateTagDraft): Promise<Tag | null> => {
    try {
      return await createTagMutation.mutateAsync(draft);
    } catch (error) {
      if (handleLimitReached(error)) return null;
      Alert.alert("タグを追加できませんでした", "同じ名前のタグがないか確認してください。");
      return null;
    }
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const input = {
        name,
        sourceUrls: urls,
        sourceType: draftSourceType,
        thumbnailUrl,
        desireLevel,
        favoriteLevel,
        personalRating,
        hallOfFame,
        visited,
        address,
        priceRange,
        memo,
      };
      // 本体・タグ・ジャンル・エリアの書き込みは十数ステートメントに分かれる。
      // ユーザーから見て1回の「保存」なので1コミットにまとめる(途中失敗時も半端に残さない)。
      return localSqliteRepository.transaction(async () => {
        const saved = id
          ? await updateManual(localSqliteRepository.restaurants, id, input)
          : await saveManual(localSqliteRepository.restaurants, input);
        await localSqliteRepository.tags.setRestaurantTags(
          saved.id,
          uniqueIds([...selectedSceneTagIds, ...selectedTagIds]),
        );
        await localSqliteRepository.genres.setRestaurantGenres(saved.id, selectedGenreIds);
        await localSqliteRepository.areas.setRestaurantAreas(saved.id, selectedAreaIds);
        return localSqliteRepository.restaurants.findById(saved.id);
      });
    },
    onSuccess: (restaurant) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["tags"] });
      queryClient.invalidateQueries({ queryKey: ["genres"] });
      queryClient.invalidateQueries({ queryKey: ["areas"] });
      if (restaurant) {
        queryClient.invalidateQueries({ queryKey: ["restaurant", restaurant.id] });
      }
      router.back();
      if (!id) {
        // 新規保存できた後にだけ、文脈付きで通知許可を尋ねる(docs/specs/resurfacing.md)。
        void promptNotificationPermissionAfterSave();
      }
    },
    onError: (error) => {
      if (error instanceof ValidationError) {
        Alert.alert("入力エラー", error.message);
        return;
      }
      Alert.alert("保存に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.delete(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 店舗削除は訪問記録もカスケードで消えるため、記録タブのページングを取り直す。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
      // フォーム(モーダル)と背後の店舗詳細をまとめて畳み、一覧まで戻る。
      router.dismissAll();
    },
    onError: () => {
      Alert.alert("削除に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const confirmDelete = () =>
    Alert.alert(
      "お店を削除",
      `「${initial?.name ?? name}」を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`,
      [
        { text: "キャンセル", style: "cancel" },
        { text: "削除", style: "destructive", onPress: () => deleteMutation.mutate() },
      ],
    );

  const saving =
    mutation.isPending ||
    createTagMutation.isPending ||
    createGenreMutation.isPending ||
    createAreaMutation.isPending;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* フォームが長くなったため、スクロール位置に関わらず保存できるヘッダボタンを置く。 */}
      <Stack.Screen
        options={{
          title: id ? "お店を編集" : "お店を登録",
          headerRight: () => (
            <Pressable
              onPress={() => mutation.mutate()}
              disabled={saving}
              hitSlop={8}
              style={[styles.headerSave, saving && styles.headerSaveDisabled]}
            >
              <Text style={styles.headerSaveLabel}>保存</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>{id ? "お店を編集" : "お店を登録"}</Text>

        <View style={styles.field}>
          <Text style={styles.label}>
            写真 <Text style={styles.optional}>任意</Text>
          </Text>
          <ImagePickerField value={thumbnailUrl} onChange={setThumbnailUrl} />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>店名</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="例: 大衆酒場 ことぶき"
            placeholderTextColor={colors.faint}
            autoFocus={!id}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            住所 <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={styles.input}
            value={address}
            onChangeText={setAddress}
            placeholder="例: 東京都新宿区西新宿1-2-3"
            placeholderTextColor={colors.faint}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            URL <Text style={styles.optional}>任意・複数登録可。空欄は保存時に除きます</Text>
          </Text>
          {urls.map((url, index) => (
            <View key={index} style={styles.urlRow}>
              <TextInput
                style={[styles.input, styles.urlInput]}
                value={url}
                onChangeText={(text) =>
                  setUrls((current) => current.map((item, i) => (i === index ? text : item)))
                }
                placeholder="https://… 共有元のリンク"
                placeholderTextColor={colors.faint}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              {urls.length > 1 && (
                <Pressable
                  onPress={() => setUrls((current) => current.filter((_, i) => i !== index))}
                  hitSlop={8}
                  style={styles.urlRemove}
                >
                  <Ionicons name="close-circle-outline" size={22} color={colors.faint} />
                </Pressable>
              )}
            </View>
          ))}
          <Pressable
            onPress={() => setUrls((current) => [...current, ""])}
            hitSlop={8}
            style={styles.urlAdd}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
            <Text style={styles.urlAddLabel}>URLを追加</Text>
          </Pressable>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>行きたい度</Text>
          <StarRating value={desireLevel} onChange={setDesireLevel} symbol="walk" />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            お気に入り度 <Text style={styles.optional}>行った後の評価。同じハートをタップで解除</Text>
          </Text>
          <StarRating value={favoriteLevel} onChange={setFavoriteLevel} allowClear symbol="heart" />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            個人的評価 <Text style={styles.optional}>自分にとっての総合点。同じ星をタップで解除</Text>
          </Text>
          <StarRating value={personalRating} onChange={setPersonalRating} allowClear />
        </View>

        <View style={styles.field}>
          <View style={styles.toggleRow}>
            <ToggleBadge
              icon="trophy"
              label="殿堂入り"
              active={hallOfFame}
              activeColor="#FFC93C"
              activeFgColor="#7A5200"
              activeBorderColor="#E8B004"
              activeGradient={colors.goldGradient}
              onPress={() => setHallOfFame((current) => !current)}
            />
            <ToggleBadge
              icon="checkmark-circle"
              label="訪問済み"
              active={visited}
              activeColor={colors.success}
              onPress={() => setVisited((current) => !current)}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            ジャンル <Text style={styles.optional}>任意・複数選択可</Text>
          </Text>
          <TagSelector
            tags={genreList}
            selectedIds={selectedGenreIds}
            onToggle={(id) =>
              setSelectedGenreIds((current) =>
                current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
              )
            }
            onCreate={createGenre}
            creating={createGenreMutation.isPending}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            エリア <Text style={styles.optional}>任意・複数選択可</Text>
          </Text>
          <TagSelector
            tags={areaList}
            selectedIds={selectedAreaIds}
            onToggle={(id) =>
              setSelectedAreaIds((current) =>
                current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
              )
            }
            onCreate={createArea}
            creating={createAreaMutation.isPending}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            予算 <Text style={styles.optional}>任意・1人あたりの目安</Text>
          </Text>
          <View style={styles.chips}>
            {PRICE_RANGE_OPTIONS.map((option) => {
              const selected = priceRange === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setPriceRange(selected ? "" : option.value)}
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

        {sceneTags.length > 0 && (
          <View style={styles.field}>
            <Text style={styles.label}>
              シーン <Text style={styles.optional}>複数選択可</Text>
            </Text>
            <View style={styles.chips}>
              {sceneTags.map((tag) => (
                <TagChip
                  key={tag.id}
                  tag={tag}
                  selected={selectedSceneTagIds.includes(tag.id)}
                  onPress={() =>
                    setSelectedSceneTagIds((current) =>
                      current.includes(tag.id)
                        ? current.filter((tagId) => tagId !== tag.id)
                        : [...current, tag.id],
                    )
                  }
                />
              ))}
            </View>
          </View>
        )}

        <View style={styles.field}>
          <Text style={styles.label}>
            メモ <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={[styles.input, styles.memo]}
            value={memo}
            onChangeText={setMemo}
            placeholder="おすすめメニュー、誰に教えてもらったかなど"
            placeholderTextColor={colors.faint}
            multiline
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            タグ <Text style={styles.optional}>任意・複数選択可</Text>
          </Text>
          <TagSelector
            tags={generalTags}
            selectedIds={selectedTagIds}
            onToggle={(tagId) =>
              setSelectedTagIds((current) =>
                current.includes(tagId)
                  ? current.filter((existing) => existing !== tagId)
                  : [...current, tagId],
              )
            }
            onCreate={createTag}
            creating={createTagMutation.isPending}
          />
        </View>

        <Text style={styles.hint}>
          エリア・ジャンル・予算は後からでもOK。まず保存して、決めるとき・行ったときに育てましょう。
        </Text>
        <Text style={styles.hint}>
          ジャンル・エリア・タグの名前変更や削除は、設定 →「ラベルの整理」からまとめてできます。
        </Text>

        <Button
          label={id ? "変更を保存" : "このお店を保存"}
          icon="checkmark"
          onPress={() => mutation.mutate()}
          disabled={saving}
        />

        {!!id && !!initial && (
          <Pressable
            style={styles.deleteLink}
            onPress={confirmDelete}
            disabled={deleteMutation.isPending}
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={16} color={colors.danger} />
            <Text style={styles.deleteLabel}>このお店を削除</Text>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    loading: { flex: 1, alignItems: "center", justifyContent: "center" },
    flex: { flex: 1 },
    container: { padding: 20, gap: 18 },
    title: { fontSize: 20, fontWeight: "700", color: c.ink },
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
    memo: { minHeight: 88, textAlignVertical: "top" },
    urlRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    urlInput: { flex: 1 },
    urlRemove: { padding: 2 },
    urlAdd: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
    urlAddLabel: { fontSize: 14, fontWeight: "600", color: c.primary },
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
    toggleRow: { flexDirection: "row", gap: 12, justifyContent: "center" },
    hint: { fontSize: 12, color: c.faint, lineHeight: 18 },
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

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}
