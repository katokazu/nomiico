import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import WebView from "react-native-webview";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant, SourceType, Tag } from "@/domain/models";
import { PRICE_RANGE_OPTIONS } from "@/domain/priceRange";
import { detectSourceType } from "@/domain/urlNormalize";
import { handleLimitReached } from "@/services/entitlement/upsell";
import { fetchOgp } from "@/services/ogp";
import { ValidationError, saveManual, updateManual } from "@/services/saveService";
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
  const { id, thumbnailUrl, sourceType, startWebSearch } = useLocalSearchParams<{
    id?: string;
    thumbnailUrl?: string;
    sourceType?: string;
    startWebSearch?: string;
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
      startWebSearch={startWebSearch === "1"}
    />
  );
}

function RestaurantFormBody({
  id,
  initial,
  draftThumbnailUrl,
  draftSourceType,
  startWebSearch,
}: {
  id?: string;
  initial: Restaurant | null;
  draftThumbnailUrl?: string;
  draftSourceType?: SourceType;
  startWebSearch?: boolean;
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
  const [webSearchOpen, setWebSearchOpen] = useState(startWebSearch ?? false);
  const [webSearchQuery, setWebSearchQuery] = useState(initial?.name ?? "");
  const [metadataLoading, setMetadataLoading] = useState(false);

  const openWebSearch = () => {
    setWebSearchQuery(name.trim() || webSearchQuery);
    setWebSearchOpen(true);
  };

  const applyWebSearchUrl = (selectedUrl: string) => {
    setUrls((current) => mergeUrlIntoList(current, selectedUrl));
    if (!name.trim() && webSearchQuery.trim()) {
      setName(webSearchQuery.trim());
    }
    setWebSearchOpen(false);
    hydrateFormFromSelectedUrl(selectedUrl);
  };

  const hydrateFormFromSelectedUrl = async (selectedUrl: string) => {
    setMetadataLoading(true);
    try {
      const ogp = await fetchOgp(selectedUrl);
      if (!ogp) {
        return;
      }

      const sourceType = detectSourceType(selectedUrl);
      const tabelogName =
        sourceType === "tabelog" && ogp.title ? extractTabelogRestaurantName(ogp.title) : undefined;

      if (tabelogName) {
        applyMetadataValue({
          fieldLabel: "店名",
          currentValue: name,
          nextValue: tabelogName,
          onApply: setName,
          shouldConfirm: !!name.trim() && name.trim() !== tabelogName,
        });
      }

      if (ogp.imageUrl) {
        applyMetadataValue({
          fieldLabel: "写真",
          currentValue: thumbnailUrl,
          nextValue: ogp.imageUrl,
          onApply: setThumbnailUrl,
          shouldConfirm: !!thumbnailUrl && thumbnailUrl !== ogp.imageUrl,
        });
      }
    } finally {
      setMetadataLoading(false);
    }
  };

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
      const onOgpUpdated = (restaurant: Restaurant) => {
        queryClient.invalidateQueries({ queryKey: ["restaurants"] });
        queryClient.invalidateQueries({ queryKey: ["restaurant", restaurant.id] });
      };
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
      const restaurant = id
        ? updateManual(localSqliteRepository.restaurants, id, input, { onOgpUpdated })
        : saveManual(localSqliteRepository.restaurants, input, { onOgpUpdated });
      const saved = await restaurant;
      await localSqliteRepository.tags.setRestaurantTags(
        saved.id,
        uniqueIds([...selectedSceneTagIds, ...selectedTagIds]),
      );
      await localSqliteRepository.genres.setRestaurantGenres(saved.id, selectedGenreIds);
      await localSqliteRepository.areas.setRestaurantAreas(saved.id, selectedAreaIds);
      return localSqliteRepository.restaurants.findById(saved.id);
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
    },
    onError: (error) => {
      if (error instanceof ValidationError) {
        Alert.alert("入力エラー", error.message);
        return;
      }
      if (handleLimitReached(error)) return;
      Alert.alert("保存に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => localSqliteRepository.restaurants.delete(id!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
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

  if (webSearchOpen) {
    return (
      <RestaurantWebSearchPanel
        query={webSearchQuery}
        onQueryChange={setWebSearchQuery}
        onSelectUrl={applyWebSearchUrl}
        onClose={() => setWebSearchOpen(false)}
      />
    );
  }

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
          {metadataLoading && (
            <View style={styles.metadataLoading}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.metadataLoadingLabel}>ページ情報を確認しています…</Text>
            </View>
          )}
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
          <Pressable style={styles.webSearchButton} onPress={openWebSearch} hitSlop={6}>
            <Ionicons name="search-outline" size={18} color={colors.primary} />
            <Text style={styles.webSearchButtonLabel}>店名でWeb検索してURLを入れる</Text>
          </Pressable>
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

type WebSearchMode = "google" | "tabelog";

function RestaurantWebSearchPanel({
  query,
  onQueryChange,
  onSelectUrl,
  onClose,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  onSelectUrl: (url: string) => void;
  onClose: () => void;
}) {
  const webViewRef = useRef<WebView>(null);
  const [mode, setMode] = useState<WebSearchMode>("google");
  const [sourceUrl, setSourceUrl] = useState(() => buildSearchUrl("google", query));
  const [currentUrl, setCurrentUrl] = useState(sourceUrl);
  const [canGoBack, setCanGoBack] = useState(false);

  const runSearch = (nextMode = mode) => {
    const nextUrl = buildSearchUrl(nextMode, query);
    setMode(nextMode);
    setSourceUrl(nextUrl);
    setCurrentUrl(nextUrl);
  };

  const selectable = isSelectableWebSearchUrl(currentUrl);

  return (
    <View style={styles.webPanel}>
      <Stack.Screen
        options={{
          title: "Webで探す",
          headerRight: () => (
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={styles.headerCloseLabel}>閉じる</Text>
            </Pressable>
          ),
        }}
      />
      <View style={styles.webSearchControls}>
        <View style={styles.webSearchInputRow}>
          <TextInput
            style={[styles.input, styles.webSearchInput]}
            value={query}
            onChangeText={onQueryChange}
            placeholder="店名やエリアを入力"
            placeholderTextColor={colors.faint}
            returnKeyType="search"
            onSubmitEditing={() => runSearch()}
          />
          <Pressable style={styles.webSearchSubmit} onPress={() => runSearch()} hitSlop={4}>
            <Ionicons name="search" size={20} color={colors.onPrimary} />
          </Pressable>
        </View>
        <View style={styles.webSearchModeRow}>
          <ModeButton
            label="Google Maps"
            selected={mode === "google"}
            onPress={() => runSearch("google")}
          />
          <ModeButton
            label="食べログ"
            selected={mode === "tabelog"}
            onPress={() => runSearch("tabelog")}
          />
        </View>
      </View>
      <WebView
        ref={webViewRef}
        source={{ uri: sourceUrl }}
        style={styles.webView}
        startInLoadingState
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        onShouldStartLoadWithRequest={(request) => isLoadableWebSearchUrl(request.url)}
        renderLoading={() => (
          <View style={styles.webLoading}>
            <ActivityIndicator />
          </View>
        )}
        onNavigationStateChange={(state) => {
          setCurrentUrl(state.url);
          setCanGoBack(state.canGoBack);
        }}
      />
      <View style={styles.webBottomBar}>
        <Pressable
          style={[styles.webBackButton, !canGoBack && styles.webDisabledButton]}
          onPress={() => webViewRef.current?.goBack()}
          disabled={!canGoBack}
        >
          <Ionicons name="chevron-back" size={20} color={colors.primary} />
          <Text style={styles.webBackButtonLabel}>戻る</Text>
        </Pressable>
        <Pressable
          style={[styles.webUseButton, !selectable && styles.webDisabledButton]}
          onPress={() => onSelectUrl(currentUrl)}
          disabled={!selectable}
        >
          <Ionicons name="link-outline" size={18} color={colors.onPrimary} />
          <Text style={styles.webUseButtonLabel}>このページで登録</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ModeButton({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable style={[styles.modeButton, selected && styles.modeButtonOn]} onPress={onPress}>
      <Text style={[styles.modeButtonLabel, selected && styles.modeButtonLabelOn]}>{label}</Text>
    </Pressable>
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
    webSearchButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      paddingVertical: 4,
    },
    webSearchButtonLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    metadataLoading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingVertical: 4,
    },
    metadataLoadingLabel: { fontSize: 12, color: c.sub },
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
    headerCloseLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    webPanel: { flex: 1, backgroundColor: c.background },
    webSearchControls: {
      gap: 10,
      padding: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      backgroundColor: c.background,
    },
    webSearchInputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
    webSearchInput: { flex: 1 },
    webSearchSubmit: {
      width: 46,
      height: 46,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radii.sm,
      backgroundColor: c.primary,
    },
    webSearchModeRow: { flexDirection: "row", gap: 8 },
    modeButton: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.sm,
      paddingVertical: 9,
      backgroundColor: c.surface,
    },
    modeButtonOn: { backgroundColor: c.primarySoft, borderColor: c.primaryBorder },
    modeButtonLabel: { fontSize: 13, fontWeight: "700", color: c.body },
    modeButtonLabelOn: { color: c.primaryDark },
    webView: { flex: 1, backgroundColor: c.surface },
    webLoading: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface,
    },
    webBottomBar: {
      flexDirection: "row",
      gap: 10,
      padding: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.surface,
    },
    webBackButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      minWidth: 86,
      borderWidth: 1,
      borderColor: c.primaryBorder,
      borderRadius: radii.sm,
      paddingVertical: 12,
      paddingHorizontal: 12,
      backgroundColor: c.surface,
    },
    webBackButtonLabel: { fontSize: 14, fontWeight: "700", color: c.primary },
    webUseButton: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderRadius: radii.sm,
      paddingVertical: 12,
      paddingHorizontal: 12,
      backgroundColor: c.primary,
    },
    webUseButtonLabel: { fontSize: 15, fontWeight: "800", color: c.onPrimary },
    webDisabledButton: { opacity: 0.45 },
  }),
);

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

function mergeUrlIntoList(current: string[], selectedUrl: string): string[] {
  const trimmed = selectedUrl.trim();
  if (!trimmed) {
    return current;
  }
  const existing = current.map((url) => url.trim()).filter(Boolean);
  if (existing.includes(trimmed)) {
    return current;
  }
  const firstEmptyIndex = current.findIndex((url) => !url.trim());
  if (firstEmptyIndex === -1) {
    return [...current, trimmed];
  }
  return current.map((url, index) => (index === firstEmptyIndex ? trimmed : url));
}

function buildSearchUrl(mode: WebSearchMode, query: string): string {
  const trimmed = query.trim();
  if (!trimmed) {
    return mode === "google" ? "https://www.google.com/maps" : "https://tabelog.com";
  }
  const encoded = encodeURIComponent(trimmed);
  return mode === "google"
    ? `https://www.google.com/maps/search/?api=1&query=${encoded}`
    : `https://tabelog.com/rstLst/?sw=${encoded}`;
}

function isSelectableWebSearchUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function isLoadableWebSearchUrl(url: string): boolean {
  if (url === "about:blank") {
    return true;
  }
  return isSelectableWebSearchUrl(url);
}

function extractTabelogRestaurantName(title: string): string {
  return title
    .replace(/\s*[-|｜]\s*食べログ.*$/, "")
    .replace(/\s*【食べログ】\s*$/, "")
    .replace(/\s*[(（][^()（）]*\/[^()（）]*[)）]\s*$/, "")
    .trim();
}

function applyMetadataValue({
  fieldLabel,
  currentValue,
  nextValue,
  onApply,
  shouldConfirm,
}: {
  fieldLabel: string;
  currentValue?: string;
  nextValue: string;
  onApply: (value: string) => void;
  shouldConfirm: boolean;
}) {
  const current = currentValue?.trim();
  const next = nextValue.trim();
  if (!next || current === next) {
    return;
  }
  if (!shouldConfirm || !current) {
    onApply(next);
    return;
  }
  Alert.alert(`${fieldLabel}を上書きしますか？`, `現在の${fieldLabel}を、取得した情報で上書きします。`, [
    { text: "そのまま", style: "cancel" },
    { text: "上書き", onPress: () => onApply(next) },
  ]);
}
