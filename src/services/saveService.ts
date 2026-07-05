import type { RestaurantRepository } from "@/data/repository";
import type { Restaurant, SaveRestaurantInput, SourceType } from "@/domain/models";
import { detectSourceType, extractFirstUrl, normalizeUrl } from "@/domain/urlNormalize";

import { fetchOgp } from "./ogp";

/**
 * 保存フロー (docs/specs/save-flow.md)。
 * URL正規化→重複判定→即時INSERT→バックグラウンドOGP取得→後追いUPDATE。
 * 保存は体感3秒以内に完了し、メタデータ取得の成否に依存しない。
 */

/** ユーザー起因の入力エラー(店名未入力など)。UI表示用 (docs/standards/coding.md #エラーハンドリング)。 */
export class ValidationError extends Error {}

export interface SaveFromUrlResult {
  restaurant: Restaurant;
  isNew: boolean;
}

export async function saveFromUrl(
  restaurantRepository: RestaurantRepository,
  url: string,
  sourceTypeHint?: SourceType,
): Promise<SaveFromUrlResult> {
  const normalizedUrl = normalizeUrl(url);

  const existing = await restaurantRepository.findByNormalizedUrl(normalizedUrl);
  if (existing) {
    return { restaurant: existing, isNew: false };
  }

  const input: SaveRestaurantInput = {
    name: provisionalName(url),
    sourceUrl: url,
    sourceType: sourceTypeHint ?? detectSourceType(url),
  };
  const created = await restaurantRepository.create(input);

  // 保存自体をブロックしない。OGP取得の成否に関わらず保存は成立している(正常系)。
  void fetchOgp(url)
    .then((ogp) => {
      if (!ogp) return undefined;
      // thumbnailUrlキーはNULL上書き規約があるため、取得できたときだけ渡す。
      return restaurantRepository.update(created.id, {
        name: ogp.title ?? created.name,
        ...(ogp.imageUrl ? { thumbnailUrl: ogp.imageUrl } : {}),
      });
    })
    .catch(() => undefined);

  return { restaurant: created, isNew: true };
}

/** 手動登録/編集フォームの入力 (docs/specs/home-and-decision-ux.md #手動登録編集フォーム)。店名のみ必須。 */
export interface ManualFormInput {
  name: string;
  /** URL欄(複数可)。空欄は保存時に除外し、先頭がsourceUrl・残りがextraUrlsになる。 */
  sourceUrls?: string[];
  sourceType?: SourceType;
  thumbnailUrl?: string;
  desireLevel?: number;
  favoriteLevel?: number;
  personalRating?: number;
  hallOfFame?: boolean;
  visited?: boolean;
  genre?: string;
  area?: string;
  address?: string;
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
  // thumbnailUrl/genre/area/address/priceRangeは空でもキーごと渡す(undefined=クリア。
  // RestaurantRepository.updateのNULL上書き規約)。
  return {
    name,
    sourceUrl,
    extraUrls,
    sourceType: input.sourceType,
    thumbnailUrl: input.thumbnailUrl?.trim() || undefined,
    desireLevel: input.desireLevel,
    favoriteLevel: input.favoriteLevel,
    personalRating: input.personalRating,
    hallOfFame: input.hallOfFame,
    visited: input.visited,
    genre: input.genre?.trim() || undefined,
    area: input.area?.trim() || undefined,
    address: input.address?.trim() || undefined,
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
  const created = await restaurantRepository.create({
    name: patch.name,
    sourceUrl: patch.sourceUrl,
    sourceType:
      patch.sourceType ?? (patch.sourceUrl ? detectSourceType(patch.sourceUrl) : "manual"),
    thumbnailUrl: patch.thumbnailUrl,
    desireLevel: patch.desireLevel,
  });

  const hasExtras =
    patch.extraUrls.length > 0 ||
    patch.genre !== undefined ||
    patch.area !== undefined ||
    patch.address !== undefined ||
    patch.priceRange !== undefined ||
    patch.memo !== undefined ||
    patch.favoriteLevel !== undefined ||
    patch.personalRating !== undefined ||
    patch.hallOfFame !== undefined ||
    patch.visited !== undefined;
  if (hasExtras) {
    return restaurantRepository.update(created.id, {
      extraUrls: patch.extraUrls,
      genre: patch.genre,
      area: patch.area,
      address: patch.address,
      priceRange: patch.priceRange,
      memo: patch.memo,
      favoriteLevel: patch.favoriteLevel,
      personalRating: patch.personalRating,
      hallOfFame: patch.hallOfFame,
      visited: patch.visited,
    });
  }
  return created;
}

/** 手動登録/編集フォームの共通編集処理。 */
export async function updateManual(
  restaurantRepository: RestaurantRepository,
  id: string,
  input: ManualFormInput,
): Promise<Restaurant> {
  const patch = validatedManualPatch(input);
  return restaurantRepository.update(id, patch);
}

/** 共有シートで受信したデータ (expo-share-intentのShareIntentから必要な部分だけ抜粋)。 */
export interface ShareIntentInput {
  type: "media" | "file" | "text" | "weburl" | null;
  webUrl?: string | null;
  text?: string | null;
  files?: { path: string }[] | null;
}

/**
 * 共有シート受信の分岐 (docs/specs/save-flow.md #エントリポイント)。
 * URL(直接 or 本文中)があればsaveFromUrlへ、画像のみはscreenshotとしてサムネイル保存、
 * それ以外はテキストを暫定名としてmanual保存する(店名未入力は「名称未設定」のまま正常系)。
 */
export async function saveFromShareIntent(
  restaurantRepository: RestaurantRepository,
  share: ShareIntentInput,
): Promise<SaveFromUrlResult> {
  const url = share.webUrl ?? extractFirstUrl(share.text ?? "");
  if (url) {
    return saveFromUrl(restaurantRepository, url);
  }

  if (share.files && share.files.length > 0) {
    const created = await restaurantRepository.create({
      name: "スクリーンショットの店",
      sourceType: "screenshot",
    });
    const updated = await restaurantRepository.update(created.id, {
      thumbnailUrl: share.files[0].path,
    });
    return { restaurant: updated, isNew: true };
  }

  const created = await restaurantRepository.create({
    name: share.text?.trim() || undefined,
    sourceType: "manual",
  });
  return { restaurant: created, isNew: true };
}

function provisionalName(sourceUrl: string): string {
  try {
    const host = new URL(sourceUrl).hostname.replace(/^www\./, "");
    return `${host} の店`;
  } catch {
    return "保存した店";
  }
}
