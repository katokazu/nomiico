import type { RestaurantRepository } from "@/data/repository";
import type { Restaurant, SourceType } from "@/domain/models";
import type { RestaurantPhoto } from "@/domain/photos";
import { pruneUrlLabels, type UrlLabels } from "@/domain/urlLabels";
import { detectSourceType } from "@/domain/urlNormalize";

/**
 * 店舗の登録・編集 (docs/specs/save-flow.md)。共有シートの受信は registration/shareIntake.ts。
 * 外部サイト本文・画像・メタデータは自動取得せず、URLはユーザー自身のメモとして保持する。
 */

/** ユーザー起因の入力エラー(店名未入力など)。UI表示用 (docs/standards/coding.md #エラーハンドリング)。 */
export class ValidationError extends Error {}

/** 手動登録/編集フォームの入力 (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。店名のみ必須。 */
export interface ManualFormInput {
  name: string;
  /** URL欄(複数可)。空欄は保存時に除外し、先頭がsourceUrl・残りがextraUrlsになる。 */
  sourceUrls?: string[];
  sourceType?: SourceType;
  thumbnailUrl?: string;
  /** 写真の全体。渡したときは thumbnailUrl より優先し、先頭が表紙になる。 */
  photos?: RestaurantPhoto[];
  nickname?: string;
  emoji?: string;
  urlLabels?: UrlLabels;
  desireLevel?: number;
  favorite?: boolean;
  personalRating?: number;
  hallOfFame?: boolean;
  visited?: boolean;
  address?: string;
  phone?: string;
  /** 登録日。下書きからの登録で、初めて残した日を引き継ぐ。新規のみ。 */
  createdAt?: string;
  priceRange?: string; // 固定選択の正準値 (src/domain/priceRange.ts)
  memo?: string; // 店舗メモ(行く前に見返す自由記述)
}

function validatedManualPatch(input: ManualFormInput) {
  const name = input.name.trim();
  if (!name) {
    throw new ValidationError("店名を入力してください");
  }
  // 値が入っている欄だけを生き残らせる。先頭が代表URL(sourceUrl)、残りはextraUrls。
  const urls = (input.sourceUrls ?? []).map((url) => url.trim()).filter(Boolean);
  const sourceUrl = urls[0];
  const extraUrls = urls.slice(1);
  // address/priceRangeは空でもキーごと渡す(undefined=クリア。
  // RestaurantRepository.updateのNULL上書き規約)。
  return {
    name,
    sourceUrl,
    extraUrls,
    sourceType: input.sourceType,
    desireLevel: input.desireLevel,
    favorite: input.favorite,
    personalRating: input.personalRating,
    hallOfFame: input.hallOfFame,
    visited: input.visited,
    address: input.address?.trim() || undefined,
    // 渡されなかったときは既存の電話番号を消さない。
    ...("nickname" in input ? { nickname: input.nickname?.trim() || undefined } : {}),
    ...("emoji" in input ? { emoji: input.emoji || undefined } : {}),
    ...("urlLabels" in input ? { urlLabels: pruneUrlLabels(urls, input.urlLabels) } : {}),
    ...("phone" in input ? { phone: input.phone?.trim() || undefined } : {}),
    priceRange: input.priceRange?.trim() || undefined,
    memo: input.memo?.trim() || undefined,
  };
}

/** 手動登録 (docs/specs/save-flow.md #エントリポイント2)。店名必須、他は任意で保存をブロックしない。 */
export async function saveManual(
  restaurantRepository: RestaurantRepository,
  input: ManualFormInput,
): Promise<Restaurant> {
  const patch = validatedManualPatch(input);
  const cover = input.photos ? undefined : input.thumbnailUrl?.trim() || undefined;
  const created = await restaurantRepository.create({
    name: patch.name,
    sourceUrl: patch.sourceUrl,
    sourceType:
      patch.sourceType ?? (patch.sourceUrl ? detectSourceType(patch.sourceUrl) : "manual"),
    thumbnailUrl: cover,
    desireLevel: patch.desireLevel,
    createdAt: input.createdAt,
  });

  const { nickname, emoji, urlLabels } = patch;
  const added = { ...(input.photos && { photos: input.photos }), nickname, emoji, urlLabels };
  const hasExtras =
    Object.values(added).some((value) => value !== undefined) ||
    patch.extraUrls.length > 0 ||
    patch.address !== undefined ||
    patch.phone !== undefined ||
    patch.priceRange !== undefined ||
    patch.memo !== undefined ||
    patch.favorite !== undefined ||
    patch.personalRating !== undefined ||
    patch.hallOfFame !== undefined ||
    patch.visited !== undefined;
  if (hasExtras) {
    const updated = await restaurantRepository.update(created.id, {
      ...added,
      extraUrls: patch.extraUrls,
      address: patch.address,
      phone: patch.phone,
      priceRange: patch.priceRange,
      memo: patch.memo,
      favorite: patch.favorite,
      personalRating: patch.personalRating,
      hallOfFame: patch.hallOfFame,
      visited: patch.visited,
    });
    return updated;
  }
  return created;
}

/** 手動登録/編集フォームの共通編集処理。 */
export async function updateManual(
  restaurantRepository: RestaurantRepository,
  id: string,
  input: ManualFormInput,
): Promise<Restaurant> {
  const patch = {
    ...validatedManualPatch(input),
    // 写真の全体が無ければ表紙だけを差し替える。undefined は表紙を外す。
    ...(input.photos
      ? { photos: input.photos }
      : { thumbnailUrl: input.thumbnailUrl?.trim() || undefined }),
  };
  const updated = await restaurantRepository.update(id, patch);
  return updated;
}
