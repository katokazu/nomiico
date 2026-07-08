import type { RestaurantRepository } from "@/data/repository";
import type { Restaurant, SaveRestaurantInput, SourceType } from "@/domain/models";
import { parseSharedText } from "@/domain/sharedTextParse";
import { detectSourceType, normalizeUrl } from "@/domain/urlNormalize";

/**
 * 保存フロー (docs/specs/save-flow.md)。
 * URL正規化→重複判定→即時INSERT。
 * 外部サイト本文・画像・メタデータは自動取得せず、URLはユーザー自身のメモとして保持する。
 */

/** ユーザー起因の入力エラー(店名未入力など)。UI表示用 (docs/standards/coding.md #エラーハンドリング)。 */
export class ValidationError extends Error {}

export interface SaveFromUrlResult {
  restaurant: Restaurant;
  isNew: boolean;
}

export interface SaveServiceOptions {
  /** @deprecated 外部サイトの自動メタデータ補完は行わない。 */
  onOgpUpdated?: (restaurant: Restaurant) => void;
}

export async function saveFromUrl(
  restaurantRepository: RestaurantRepository,
  url: string,
  sourceTypeHint?: SourceType,
  options: SaveServiceOptions = {},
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
  void options;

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
  // thumbnailUrl/address/priceRangeは空でもキーごと渡す(undefined=クリア。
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
    address: input.address?.trim() || undefined,
    priceRange: input.priceRange?.trim() || undefined,
    memo: input.memo?.trim() || undefined,
  };
}

/** 手動登録 (docs/specs/save-flow.md #エントリポイント2)。店名必須、他は任意で保存をブロックしない。 */
export async function saveManual(
  restaurantRepository: RestaurantRepository,
  input: ManualFormInput,
  options: SaveServiceOptions = {},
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
    patch.address !== undefined ||
    patch.priceRange !== undefined ||
    patch.memo !== undefined ||
    patch.favoriteLevel !== undefined ||
    patch.personalRating !== undefined ||
    patch.hallOfFame !== undefined ||
    patch.visited !== undefined;
  if (hasExtras) {
    const updated = await restaurantRepository.update(created.id, {
      extraUrls: patch.extraUrls,
      address: patch.address,
      priceRange: patch.priceRange,
      memo: patch.memo,
      favoriteLevel: patch.favoriteLevel,
      personalRating: patch.personalRating,
      hallOfFame: patch.hallOfFame,
      visited: patch.visited,
    });
    void options;
    return updated;
  }
  void options;
  return created;
}

/** 手動登録/編集フォームの共通編集処理。 */
export async function updateManual(
  restaurantRepository: RestaurantRepository,
  id: string,
  input: ManualFormInput,
  options: SaveServiceOptions = {},
): Promise<Restaurant> {
  const patch = validatedManualPatch(input);
  const updated = await restaurantRepository.update(id, patch);
  void options;
  return updated;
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
 * 共有/コピーされたテキストを parseSharedText で解析し、店名・住所を拾って補完する
 * (外部サイトの取得はしない。ユーザーが共有した文字列を解釈するだけ)。
 * URL(直接 or 本文中)があればsaveFromUrlへ、画像のみはscreenshotとしてサムネイル保存、
 * それ以外はテキストを暫定名としてmanual保存する(店名未入力は「名称未設定」のまま正常系)。
 */
export async function saveFromShareIntent(
  restaurantRepository: RestaurantRepository,
  share: ShareIntentInput,
  options: SaveServiceOptions = {},
): Promise<SaveFromUrlResult> {
  const parsed = parseSharedText(share.text ?? "");
  const url = share.webUrl ?? parsed.url;
  if (url) {
    const result = await saveFromUrl(restaurantRepository, url, undefined, options);
    // 新規保存のときだけ、共有テキストから拾えた店名・住所で仮名/空欄を上書きする。
    if (result.isNew && (parsed.name || parsed.address)) {
      const updated = await restaurantRepository.update(result.restaurant.id, {
        ...(parsed.name ? { name: parsed.name } : {}),
        ...(parsed.address ? { address: parsed.address } : {}),
      });
      return { restaurant: updated, isNew: true };
    }
    return result;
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
    name: parsed.name ?? (share.text?.trim() || undefined),
    sourceType: "manual",
  });
  if (parsed.address) {
    const updated = await restaurantRepository.update(created.id, { address: parsed.address });
    return { restaurant: updated, isNew: true };
  }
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
