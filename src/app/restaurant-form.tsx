import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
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
import { ValidationError, saveManual, updateManual } from "@/services/saveService";
import { Button } from "@/ui/Button";
import { StarRating } from "@/ui/StarRating";

/**
 * 手動登録/編集の共通フォーム (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * 保存タブの「＋」、保存完了画面の「詳細を追加する」、店舗詳細の「編集」から共通で開く。
 * 店名のみ必須、URL/ジャンル/エリア/予算は任意(docs/specs/save-flow.md)。
 * idクエリがあれば編集、無ければ新規登録。
 */

const GENRE_PRESETS = ["焼肉", "焼鳥", "ラーメン", "カフェ", "居酒屋"];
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
  const [sourceUrl, setSourceUrl] = useState(initial?.sourceUrl ?? "");
  const [thumbnailUrl] = useState(initial?.thumbnailUrl ?? draftThumbnailUrl);
  const [desireLevel, setDesireLevel] = useState(initial?.desireLevel ?? 3);
  const [genre, setGenre] = useState(initial?.genre ?? "");
  const [area, setArea] = useState(initial?.area ?? "");
  const [priceRange, setPriceRange] = useState(initial?.priceRange ?? "");
  const [selectedSceneTagIds, setSelectedSceneTagIds] = useState(
    () => initial?.tags.filter((tag) => tag.category === "situation").map((tag) => tag.id) ?? [],
  );
  const [selectedTagIds, setSelectedTagIds] = useState(
    () => initial?.tags.filter((tag) => tag.category !== "situation").map((tag) => tag.id) ?? [],
  );
  const [newTagIcon, setNewTagIcon] = useState("");
  const [newTagName, setNewTagName] = useState("");

  const { data: tags } = useQuery({
    queryKey: ["tags"],
    queryFn: () => localSqliteRepository.tags.listTags(),
  });
  const allTags = tags ?? [];
  const sceneTags = (tags ?? [])
    .filter((tag) => tag.category === "situation")
    .sort((a, b) => sceneOrder(a.name) - sceneOrder(b.name));
  const generalTags = (tags ?? [])
    .filter((tag) => tag.category !== "situation")
    .sort((a, b) => a.name.localeCompare(b.name, "ja"));

  const createTagMutation = useMutation({
    mutationFn: ({ name, icon }: { name: string; icon?: string }) =>
      localSqliteRepository.tags.createTag(name, "custom", icon),
    onSuccess: (tag) => {
      setSelectedTagIds((current) => uniqueIds([...current, tag.id]));
      setNewTagName("");
      setNewTagIcon("");
      queryClient.invalidateQueries({ queryKey: ["tags"] });
    },
    onError: () => {
      Alert.alert("タグを追加できませんでした", "同じ名前のタグがないか確認してください。");
    },
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const input = {
        name,
        sourceUrl: sourceUrl.trim() || undefined,
        sourceType: draftSourceType,
        thumbnailUrl,
        desireLevel,
        genre,
        area,
        priceRange,
      };
      const restaurant = id
        ? updateManual(localSqliteRepository.restaurants, id, input)
        : saveManual(localSqliteRepository.restaurants, input);
      const saved = await restaurant;
      await localSqliteRepository.tags.setRestaurantTags(
        saved.id,
        uniqueIds([...selectedSceneTagIds, ...selectedTagIds]),
      );
      return localSqliteRepository.restaurants.findById(saved.id);
    },
    onSuccess: (restaurant) => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      queryClient.invalidateQueries({ queryKey: ["tags"] });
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
      Alert.alert("保存に失敗しました", "しばらくしてからもう一度お試しください。");
    },
  });

  const addTag = () => {
    const name = newTagName.trim();
    const icon = newTagIcon.trim() || undefined;
    if (!name) {
      Alert.alert("タグ名を入力してください");
      return;
    }
    const existing = allTags.find((tag) => tag.name === name);
    if (existing) {
      if (existing.category === "situation") {
        setSelectedSceneTagIds((current) => uniqueIds([...current, existing.id]));
      } else {
        setSelectedTagIds((current) => uniqueIds([...current, existing.id]));
      }
      setNewTagName("");
      setNewTagIcon("");
      return;
    }
    createTagMutation.mutate({ name, icon });
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>{id ? "お店を編集" : "お店を登録"}</Text>

        {!!thumbnailUrl && (
          <Image source={{ uri: thumbnailUrl }} style={styles.previewImage} resizeMode="cover" />
        )}

        <View style={styles.field}>
          <Text style={styles.label}>店名</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="例: 大衆酒場 ことぶき"
            autoFocus={!id}
          />
        </View>

        {sceneTags.length > 0 && (
          <View style={styles.field}>
            <Text style={styles.label}>
              シーン <Text style={styles.optional}>複数選択可</Text>
            </Text>
            <View style={styles.chips}>
              {sceneTags.map((tag) => {
                const selected = selectedSceneTagIds.includes(tag.id);
                return (
                  <Pressable
                    key={tag.id}
                    onPress={() =>
                      setSelectedSceneTagIds((current) =>
                        current.includes(tag.id)
                          ? current.filter((tagId) => tagId !== tag.id)
                          : [...current, tag.id],
                      )
                    }
                    style={[styles.chip, selected && styles.chipOn]}
                  >
                    <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>
                      {tagLabel(tag)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        <View style={styles.field}>
          <Text style={styles.label}>
            タグ <Text style={styles.optional}>任意・複数選択可</Text>
          </Text>
          {generalTags.length > 0 && (
            <View style={styles.chips}>
              {generalTags.map((tag) => {
                const selected = selectedTagIds.includes(tag.id);
                return (
                  <Pressable
                    key={tag.id}
                    onPress={() =>
                      setSelectedTagIds((current) =>
                        current.includes(tag.id)
                          ? current.filter((tagId) => tagId !== tag.id)
                          : [...current, tag.id],
                      )
                    }
                    style={[styles.chip, selected && styles.chipOn]}
                  >
                    <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>
                      {tagLabel(tag)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <View style={styles.tagCreator}>
            <TextInput
              style={[styles.input, styles.iconInput]}
              value={newTagIcon}
              onChangeText={setNewTagIcon}
              placeholder="アイコン"
              maxLength={4}
            />
            <TextInput
              style={[styles.input, styles.tagNameInput]}
              value={newTagName}
              onChangeText={setNewTagName}
              placeholder="例: 個室、辛い、駅近"
            />
            <Pressable
              style={[styles.addTagButton, createTagMutation.isPending && styles.disabled]}
              onPress={addTag}
              disabled={createTagMutation.isPending}
            >
              <Text style={styles.addTagButtonLabel}>追加</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            URL <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={styles.input}
            value={sourceUrl}
            onChangeText={setSourceUrl}
            placeholder="https://… 共有元のリンク"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>行きたい度</Text>
          <StarRating value={desireLevel} onChange={setDesireLevel} />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            ジャンル <Text style={styles.optional}>任意</Text>
          </Text>
          <View style={styles.chips}>
            {GENRE_PRESETS.map((preset) => (
              <Pressable
                key={preset}
                onPress={() => setGenre(genre === preset ? "" : preset)}
                style={[styles.chip, genre === preset && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, genre === preset && styles.chipLabelOn]}>
                  {preset}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={genre}
            onChangeText={setGenre}
            placeholder="その他のジャンルを入力"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            エリア <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={styles.input}
            value={area}
            onChangeText={setArea}
            placeholder="例: 渋谷"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>
            予算 <Text style={styles.optional}>任意</Text>
          </Text>
          <TextInput
            style={styles.input}
            value={priceRange}
            onChangeText={setPriceRange}
            placeholder="例: 3000円"
          />
        </View>

        <Text style={styles.hint}>
          エリア・ジャンル・予算は後からでもOK。まず保存して、決めるとき・行ったときに育てましょう。
        </Text>

        <Button
          label={id ? "変更を保存" : "このお店を保存"}
          onPress={() => mutation.mutate()}
          disabled={mutation.isPending || createTagMutation.isPending}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1 },
  container: { padding: 20, gap: 18 },
  title: { fontSize: 20, fontWeight: "700" },
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: "600", color: "#374151" },
  optional: { fontSize: 12, color: "#9CA3AF", fontWeight: "400" },
  input: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  previewImage: { width: "100%", height: 180, borderRadius: 12, backgroundColor: "#E5E7EB" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagCreator: { flexDirection: "row", gap: 8, alignItems: "center" },
  iconInput: { width: 74, textAlign: "center" },
  tagNameInput: { flex: 1 },
  addTagButton: {
    backgroundColor: "#111827",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  addTagButtonLabel: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  chip: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: "#208AEF", borderColor: "#208AEF" },
  chipLabel: { fontSize: 13, color: "#374151" },
  chipLabelOn: { color: "#FFFFFF", fontWeight: "600" },
  hint: { fontSize: 12, color: "#9CA3AF", lineHeight: 18 },
});

function sceneOrder(name: string): number {
  const index = SCENE_TAG_ORDER.indexOf(name);
  return index === -1 ? SCENE_TAG_ORDER.length : index;
}

function tagLabel(tag: Tag): string {
  return tag.icon ? `${tag.icon} ${tag.name}` : tag.name;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}
