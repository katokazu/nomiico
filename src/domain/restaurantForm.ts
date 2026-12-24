import { isEmptyDraftForm } from "./draft";
import type { Draft, DraftForm, DraftLabel, Restaurant, SaveDraftInput, SourceType } from "./models";
import { CENTER, mergePhotos, toPhoto, type RestaurantPhoto } from "./photos";
import { pruneUrlLabels, type UrlLabels } from "./urlLabels";
import { isHttpUrl } from "./urlNormalize";

/**
 * 登録/編集フォームの値と、その変換 (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。
 * 店舗・下書き・入力途中の保存を同じ値で扱い、未保存の変更の有無もここで判定する。
 */
export interface RestaurantFormValues {
  name: string;
  address: string;
  phone: string;
  urls: string[]; // 空欄も1行として持つ。最低1行
  /** URLごとの名前と用途。URLをキーにするので、並べ替えや削除でずれない。 */
  urlLabels?: UrlLabels;
  photos: RestaurantPhoto[]; // 先頭が表紙
  nickname: string;
  emoji: string;
  memo: string;
  desireLevel: number;
  personalRating: number;
  hallOfFame: boolean;
  visited: boolean;
  favorite: boolean;
  priceRange: string;
  genreIds: string[];
  areaIds: string[];
  tagIds: string[]; // シーンと汎用タグの両方
  /** null = 触っていない。新規では、いま選んでいるリストに入れる。 */
  listIds: string[] | null;
}

export const DEFAULT_DESIRE_LEVEL = 3;

export function emptyFormValues(patch: Partial<RestaurantFormValues> = {}): RestaurantFormValues {
  return {
    name: "",
    address: "",
    phone: "",
    urls: [""],
    photos: [],
    nickname: "",
    emoji: "",
    memo: "",
    desireLevel: DEFAULT_DESIRE_LEVEL,
    personalRating: 0,
    hallOfFame: false,
    visited: false,
    favorite: false,
    priceRange: "",
    genreIds: [],
    areaIds: [],
    tagIds: [],
    listIds: null,
    ...patch,
  };
}

export function formValuesFromRestaurant(restaurant: Restaurant): RestaurantFormValues {
  const urls = [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])].filter(
    (url): url is string => !!url,
  );
  return {
    name: restaurant.name,
    address: restaurant.address ?? "",
    phone: restaurant.phone ?? "",
    urls: urls.length > 0 ? urls : [""],
    urlLabels: restaurant.urlLabels,
    photos: restaurant.photos ?? [],
    nickname: restaurant.nickname ?? "",
    emoji: restaurant.emoji ?? "",
    memo: restaurant.memo ?? "",
    desireLevel: restaurant.desireLevel,
    personalRating: restaurant.personalRating,
    hallOfFame: restaurant.hallOfFame,
    visited: restaurant.visited,
    favorite: restaurant.favorite,
    priceRange: restaurant.priceRange ?? "",
    genreIds: restaurant.genres.map((genre) => genre.id),
    areaIds: restaurant.areas.map((area) => area.id),
    tagIds: restaurant.tags.map((tag) => tag.id),
    listIds: restaurant.lists.map((list) => list.id),
  };
}

export interface FormLabels {
  genres: DraftLabel[];
  areas: DraftLabel[];
  tags: DraftLabel[];
  lists: DraftLabel[];
}

/**
 * 下書きをフォームに戻す (docs/specs/drafts.md #正式登録とリスト)。
 * 消えたラベルは外して名前を返し、画面で知らせる。
 * リストは、本人が選んでいた場合はそれを、選んでいなければ保存時のリストが
 * いまも選択中のときだけ入れる(別のリストへ勝手に入れない)。
 */
export function formValuesFromDraft(
  draft: Draft,
  available: FormLabels,
  activeListId: string | null,
): { values: RestaurantFormValues; missingLabels: string[] } {
  const form = draft.form;
  const missingLabels: string[] = [];
  const existing = (picked: DraftLabel[] | undefined, all: DraftLabel[]) =>
    (picked ?? []).flatMap((label) => {
      const found = all.find((item) => item.id === label.id);
      if (!found) missingLabels.push(label.name);
      return found ? [found.id] : [];
    });

  let listIds: string[];
  if (form?.lists) {
    listIds = existing(form.lists, available.lists);
  } else if (draft.listId && !draft.listName) {
    missingLabels.push("保存時のリスト");
    listIds = [];
  } else {
    listIds = draft.listId && draft.listId === activeListId ? [draft.listId] : [];
  }

  return {
    values: emptyFormValues({
      name: form?.name ?? "",
      address: form?.address ?? "",
      phone: form?.phone ?? "",
      urls: draft.urls.length > 0 ? [...draft.urls] : [""],
      urlLabels: form?.urlLabels,
      photos: draftPhotos(draft),
      nickname: form?.nickname ?? "",
      emoji: form?.emoji ?? "",
      memo: draft.memo ?? "",
      desireLevel: form?.desireLevel ?? DEFAULT_DESIRE_LEVEL,
      personalRating: form?.personalRating ?? 0,
      hallOfFame: form?.hallOfFame ?? false,
      visited: form?.visited ?? false,
      favorite: form?.favorite ?? false,
      priceRange: form?.priceRange ?? "",
      genreIds: existing(form?.genres, available.genres),
      areaIds: existing(form?.areas, available.areas),
      tagIds: existing(form?.tags, available.tags),
      listIds,
    }),
    missingLabels,
  };
}

function draftPhotos({ imageUri, form }: Draft): RestaurantPhoto[] {
  const extras = form?.photos ?? [];
  if (!imageUri) return extras;
  return mergePhotos([toPhoto(imageUri, form?.coverFocus?.focusX, form?.coverFocus?.focusY)], extras);
}

/** 入力途中のフォームを下書きにする (D8)。初期値のままの項目は残さない。 */
export function draftInputFromForm(
  values: RestaurantFormValues,
  labels: FormLabels,
  options: { sourceType?: SourceType; listId?: string } = {},
): SaveDraftInput {
  const named = (ids: string[], all: DraftLabel[]) => {
    const picked = all
      .filter((label) => ids.includes(label.id))
      .map(({ id, name }) => ({ id, name }));
    return picked.length > 0 ? picked : undefined;
  };
  // URLとして扱えない入力は捨てず、メモに残す。
  const typedUrls = values.urls.map((url) => url.trim()).filter(Boolean);
  const invalidUrls = typedUrls.filter((url) => !isHttpUrl(url));
  const [cover, ...extraPhotos] = values.photos;
  const urls = typedUrls.filter(isHttpUrl);
  const form: DraftForm = {
    version: 1,
    nickname: values.nickname.trim() || undefined,
    emoji: values.emoji || undefined,
    urlLabels: pruneUrlLabels(urls, values.urlLabels),
    photos: extraPhotos.length > 0 ? extraPhotos : undefined,
    coverFocus:
      cover && (cover.focusX !== CENTER || cover.focusY !== CENTER)
        ? { focusX: cover.focusX, focusY: cover.focusY }
        : undefined,
    name: values.name.trim() || undefined,
    address: values.address.trim() || undefined,
    phone: values.phone.trim() || undefined,
    priceRange: values.priceRange || undefined,
    desireLevel: values.desireLevel === DEFAULT_DESIRE_LEVEL ? undefined : values.desireLevel,
    personalRating: values.personalRating || undefined,
    favorite: values.favorite || undefined,
    hallOfFame: values.hallOfFame || undefined,
    visited: values.visited || undefined,
    genres: named(values.genreIds, labels.genres),
    areas: named(values.areaIds, labels.areas),
    tags: named(values.tagIds, labels.tags),
    lists: values.listIds ? named(values.listIds, labels.lists) : undefined,
  };
  return {
    memo: [values.memo.trim(), ...invalidUrls].filter(Boolean).join("\n") || undefined,
    imageUri: cover?.uri,
    urls,
    sourceType: options.sourceType,
    listId: options.listId,
    form: isEmptyDraftForm(form) && !form.coverFocus ? undefined : form,
  };
}

/** 保存していない変更があるか。空のURL欄の増減や、選んだ順番の違いは変更とみなさない。 */
export function isFormDirty(a: RestaurantFormValues, b: RestaurantFormValues): boolean {
  return comparable(a) !== comparable(b);
}

function comparable(values: RestaurantFormValues): string {
  return JSON.stringify([
    values.name,
    values.address,
    values.phone,
    values.urls.map((url) => url.trim()).filter(Boolean),
    values.photos,
    values.nickname,
    values.emoji,
    Object.entries(pruneUrlLabels(values.urls, values.urlLabels) ?? {}).sort(([x], [y]) =>
      x < y ? -1 : 1,
    ),
    values.memo,
    values.desireLevel,
    values.personalRating,
    values.hallOfFame,
    values.visited,
    values.favorite,
    values.priceRange,
    [...values.genreIds].sort(),
    [...values.areaIds].sort(),
    [...values.tagIds].sort(),
    values.listIds ? [...values.listIds].sort() : null,
  ]);
}
