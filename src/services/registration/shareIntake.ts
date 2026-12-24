import type { LocalSqliteRepository } from "@/data/sqlite";
import { hasDraftContent } from "@/domain/draft";
import type { Draft, Restaurant, RestaurantList, SaveDraftInput } from "@/domain/models";
import { interpretShare, shareEventKey } from "@/domain/shareContent";
import { tryNormalizeUrl } from "@/domain/urlNormalize";
import { saveManual } from "@/services/saveService";

/**
 * 共有シートで受け取った内容の保存先を決めて書き込む (docs/specs/drafts.md D5 #保存先の判定表)。
 * 受信した時点で保存を終え、画面は結果を見せるだけにする。
 */

export interface IncomingShare {
  text?: string | null;
  webUrl?: string | null;
  files?: { fileName?: string; size?: number | null; path?: string }[] | null;
  /** 端末の永続領域へコピー済みの画像。 */
  imageUri?: string;
}

export type ShareIntakeResult =
  | { kind: "empty" }
  /** 既存の店とURLが一致。content に追記できる情報があれば extra に入る。 */
  | { kind: "existingRestaurant"; restaurant: Restaurant; extra?: SaveDraftInput }
  | { kind: "existingDraft"; draft: Draft; extra?: SaveDraftInput }
  | { kind: "restaurant"; restaurant: Restaurant; list: RestaurantList | null; content: SaveDraftInput }
  | { kind: "draft"; draft: Draft };

/** OSが同じ共有を配り直したとみなす時間。これより後の同じ内容は、本人の新しい操作として扱う。 */
export const REDELIVERY_WINDOW_MS = 10 * 60 * 1000;

export async function intakeShare(
  repository: LocalSqliteRepository,
  share: IncomingShare,
  now: Date = new Date(),
): Promise<ShareIntakeResult> {
  const { urls, memo, shop } = interpretShare({
    text: share.text,
    webUrl: share.webUrl,
    hasImage: !!share.imageUri,
  });
  const activeList = await repository.lists.getAutoAddList();
  const content: SaveDraftInput = {
    memo,
    urls,
    imageUri: share.imageUri,
    listId: activeList?.id,
  };
  if (!hasDraftContent(content)) return { kind: "empty" };

  const key = shareEventKey({ ...share, hasImage: !!share.imageUri });
  return repository.transaction(async () => {
    const repeated = await findRepeated(repository, key, content, activeList, now);
    if (repeated) return repeated;

    for (const url of urls) {
      const normalized = tryNormalizeUrl(url);
      if (!normalized) continue;
      const restaurant = await repository.restaurants.findByNormalizedUrl(normalized);
      if (restaurant) {
        return { kind: "existingRestaurant", restaurant, extra: newForRestaurant(restaurant, content) };
      }
    }
    for (const url of urls) {
      const normalized = tryNormalizeUrl(url);
      const draft = normalized ? await repository.drafts.findByNormalizedUrl(normalized) : null;
      if (draft) return { kind: "existingDraft", draft, extra: newForDraft(draft, content) };
    }

    const remember = (kind: "draft" | "restaurant", id: string) =>
      repository.settings.setPreference("lastShare", { key, at: now.toISOString(), kind, id });

    if (shop) {
      const created = await saveManual(repository.restaurants, {
        name: shop.name,
        address: shop.address,
        phone: shop.phone,
        sourceUrls: urls,
        thumbnailUrl: share.imageUri,
      });
      if (activeList) await repository.lists.addRestaurantsToList(activeList.id, [created.id]);
      await remember("restaurant", created.id);
      const restaurant = (await repository.restaurants.findById(created.id))!;
      return { kind: "restaurant", restaurant, list: activeList, content };
    }

    const draft = await repository.drafts.create(content);
    await remember("draft", draft.id);
    return { kind: "draft", draft };
  });
}

/** 直前と同じ共有で、そのとき作ったものがまだ残っていれば、その結果を返す。 */
async function findRepeated(
  repository: LocalSqliteRepository,
  key: string,
  content: SaveDraftInput,
  activeList: RestaurantList | null,
  now: Date,
): Promise<ShareIntakeResult | null> {
  const { lastShare } = await repository.settings.getPreferences();
  if (!lastShare || lastShare.key !== key) return null;
  const elapsed = now.getTime() - new Date(lastShare.at).getTime();
  if (!(elapsed >= 0 && elapsed <= REDELIVERY_WINDOW_MS)) return null;
  if (lastShare.kind === "draft") {
    const draft = await repository.drafts.findById(lastShare.id);
    return draft && { kind: "draft", draft };
  }
  const restaurant = await repository.restaurants.findById(lastShare.id);
  if (!restaurant) return null;
  const list = restaurant.lists.find((item) => item.id === activeList?.id) ?? null;
  return { kind: "restaurant", restaurant, list, content };
}

function newForRestaurant(restaurant: Restaurant, content: SaveDraftInput): SaveDraftInput | undefined {
  const known = [restaurant.sourceUrl, ...(restaurant.extraUrls ?? [])];
  return onlyNew(content, known, [
    restaurant.memo,
    // 店名・住所・電話だけの共有文は、すでに店が持っている情報なので追記とみなさない。
    restaurant.name,
    restaurant.address,
    restaurant.phone,
  ]);
}

function newForDraft(draft: Draft, content: SaveDraftInput): SaveDraftInput | undefined {
  return onlyNew(content, draft.urls, [draft.memo]);
}

/** すでに持っている情報を除いた残り。何も残らなければ undefined(同じURLだけの再送では増やさない)。 */
function onlyNew(
  content: SaveDraftInput,
  knownUrls: (string | undefined)[],
  knownTexts: (string | undefined)[],
): SaveDraftInput | undefined {
  const urlKeys = new Set(knownUrls.map((url) => tryNormalizeUrl(url)).filter(Boolean));
  const urls = (content.urls ?? []).filter((url) => !urlKeys.has(tryNormalizeUrl(url)));
  const texts = knownTexts.filter((text): text is string => !!text);
  const hasNewLine = (content.memo ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .some((line) => !texts.some((text) => text.includes(line)));
  if (!hasNewLine && urls.length === 0 && !content.imageUri) return undefined;
  // 残すときは元のURLも持たせる。あとで追記先の店・下書きを見つけられるように。
  return { ...content, memo: hasNewLine ? content.memo : undefined };
}

/** 既存の下書きへ追記する。URLは差分だけ、メモは末尾へ。写真は空いているときだけ入れる。 */
export async function appendToDraft(
  repository: LocalSqliteRepository,
  draft: Draft,
  extra: SaveDraftInput,
): Promise<{ draft: Draft; imageKept: boolean }> {
  const known = new Set(draft.urls.map((url) => tryNormalizeUrl(url)));
  const imageConflict = !!extra.imageUri && !!draft.imageUri;
  const updated = await repository.drafts.update(
    draft.id,
    {
      memo: [draft.memo, extra.memo].filter(Boolean).join("\n---\n") || undefined,
      urls: [...draft.urls, ...(extra.urls ?? []).filter((url) => !known.has(tryNormalizeUrl(url)))],
      ...(extra.imageUri && !draft.imageUri ? { imageUri: extra.imageUri } : {}),
    },
    draft.updatedAt,
  );
  return { draft: updated, imageKept: imageConflict };
}
