import type { LocalSqliteRepository } from "@/data/sqlite";
import { DraftConflictError } from "@/domain/draft";
import type { AppendPlan } from "@/domain/appendPlan";
import type { Draft, Restaurant, SaveDraftInput, SourceType } from "@/domain/models";
import { coverFirst, mergePhotos } from "@/domain/photos";
import type { RestaurantFormValues } from "@/domain/restaurantForm";
import { tryNormalizeUrl } from "@/domain/urlNormalize";
import { protectImage } from "@/services/media/imageProtection";
import { saveManual, updateManual, type ManualFormInput } from "@/services/saveService";

/**
 * 店舗の登録・取り消し・既存店への追記 (docs/specs/drafts.md、docs/specs/save-and-browse.md A2・A4・A10)。
 * 店舗・ラベル・リスト・下書きの消し込みは、どれもユーザーから見て1操作なので1コミットにまとめる。
 */

/** 店が別の画面で変わったか消えたため、確認した内容のまま書き込めない。 */
export class RestaurantConflictError extends Error {
  constructor() {
    super("このお店は別の画面で変更されています。開き直してください。");
    this.name = "RestaurantConflictError";
  }
}

const RECENT_TAG_LIMIT = 30;

export interface SaveRestaurantFormParams {
  /** 指定すれば編集、無ければ新規。 */
  id?: string;
  values: RestaurantFormValues;
  /** 書き込むリスト。undefined なら所属を変えない(編集で Pro でないとき)。 */
  listIds?: string[];
  sourceType?: SourceType;
  /** 下書きからの登録。店舗の作成と同時に消し込む。 */
  draft?: Draft;
}

export async function saveRestaurantForm(
  repository: LocalSqliteRepository,
  { id, values, listIds, sourceType, draft }: SaveRestaurantFormParams,
): Promise<Restaurant> {
  const input: ManualFormInput = {
    name: values.name,
    sourceUrls: values.urls,
    sourceType,
    photos: values.photos,
    nickname: values.nickname,
    emoji: values.emoji,
    urlLabels: values.urlLabels,
    desireLevel: values.desireLevel,
    favorite: values.favorite,
    personalRating: values.personalRating,
    hallOfFame: values.hallOfFame,
    visited: values.visited,
    address: values.address,
    phone: values.phone,
    priceRange: values.priceRange,
    memo: values.memo,
  };
  return repository.transaction(async () => {
    // 取り消しで下書きを戻したときに写真が残っているよう、整理の対象から外しておく。
    [draft?.imageUri, ...(draft?.form?.photos ?? []).map(({ uri }) => uri)].forEach(protectImage);
    if (draft) await repository.drafts.consume(draft.id, draft.updatedAt);
    const saved = id
      ? await updateManual(repository.restaurants, id, input)
      : // 下書きからの登録では、初めて残した日を登録日にする。
        await saveManual(repository.restaurants, { ...input, createdAt: draft?.createdAt });
    await repository.tags.setRestaurantTags(saved.id, unique(values.tagIds));
    await repository.genres.setRestaurantGenres(saved.id, unique(values.genreIds));
    await repository.areas.setRestaurantAreas(saved.id, unique(values.areaIds));
    if (listIds) await repository.lists.setRestaurantLists(saved.id, unique(listIds));
    await rememberTags(repository, values.tagIds);
    return requireRestaurant(repository, saved.id);
  });
}

/** 最近使ったタグを先頭に積む (docs/specs/save-and-browse.md A7)。 */
async function rememberTags(repository: LocalSqliteRepository, tagIds: string[]): Promise<void> {
  if (tagIds.length === 0) return;
  const { recentTagIds = [] } = await repository.settings.getPreferences();
  await repository.settings.setPreference(
    "recentTagIds",
    unique([...tagIds, ...recentTagIds]).slice(0, RECENT_TAG_LIMIT),
  );
}

/** 保存直後の取り消しに要る情報。restaurant は保存した時点の姿。 */
export interface RegistrationReceipt {
  restaurant: Restaurant;
  draft?: Draft;
}

/**
 * 直前の新規登録を取り消す (A4)。登録後に編集・訪問・決定・ピン留めなどで変わった店は
 * 消さずに false を返す。下書きからの登録なら、元の下書きを戻す。
 */
export async function undoRegistration(
  repository: LocalSqliteRepository,
  { restaurant, draft }: RegistrationReceipt,
): Promise<boolean> {
  return repository.transaction(async () => {
    if (!(await isUntouched(repository, restaurant))) return false;
    await repository.restaurants.delete(restaurant.id);
    if (draft) await repository.drafts.restore(draft);
    return true;
  });
}

/** 登録したばかりの店を下書きに移す (D5「あとで整理に移す」)。変わっていれば null。 */
export async function moveToDraft(
  repository: LocalSqliteRepository,
  { restaurant }: RegistrationReceipt,
  draft: SaveDraftInput,
): Promise<Draft | null> {
  return repository.transaction(async () => {
    if (!(await isUntouched(repository, restaurant))) return null;
    const created = await repository.drafts.create(draft);
    await repository.restaurants.delete(restaurant.id);
    return created;
  });
}

async function isUntouched(repository: LocalSqliteRepository, saved: Restaurant): Promise<boolean> {
  const current = await repository.restaurants.findById(saved.id);
  if (!current || fingerprint(current) !== fingerprint(saved)) return false;
  return (await repository.visits.listByRestaurant(saved.id)).length === 0;
}

function fingerprint(restaurant: Restaurant): string {
  const ids = (labels: { id: string }[]) => labels.map((label) => label.id).sort();
  return JSON.stringify([
    restaurant.updatedAt,
    restaurant.favorite,
    restaurant.pinnedAt ?? null,
    restaurant.archived,
    restaurant.visitCount,
    restaurant.lastSuggestedAt ?? null,
    ids(restaurant.tags),
    ids(restaurant.genres),
    ids(restaurant.areas),
    ids(restaurant.lists),
  ]);
}

/**
 * 今回の保存で自動的に入れたリストだけを付け替える (A10)。以前からの所属は変えない。
 * to が null なら今回の所属だけを外す。
 */
export async function moveAutoAddedList(
  repository: LocalSqliteRepository,
  restaurantId: string,
  from: string | null,
  to: string | null,
): Promise<Restaurant> {
  return repository.transaction(async () => {
    const current = await requireRestaurant(repository, restaurantId);
    const listIds = current.lists.map((list) => list.id).filter((id) => id !== from);
    await repository.lists.setRestaurantLists(restaurantId, unique(to ? [...listIds, to] : listIds));
    return requireRestaurant(repository, restaurantId);
  });
}

export interface DuplicateCandidate {
  restaurant: Restaurant;
  reason: "url" | "name";
  sameAddress: boolean;
}

/** 登録しようとしている内容と重なりそうな店 (A2)。URLの一致、同じ住所、登録の古い順に並べる。 */
export async function findDuplicateCandidates(
  repository: LocalSqliteRepository,
  input: { name: string; urls: string[]; address?: string; excludeId?: string },
): Promise<DuplicateCandidate[]> {
  const found = new Map<string, DuplicateCandidate>();
  const add = (restaurant: Restaurant, reason: DuplicateCandidate["reason"]) => {
    if (restaurant.id === input.excludeId || found.has(restaurant.id)) return;
    found.set(restaurant.id, {
      restaurant,
      reason,
      sameAddress: addressKey(input.address) !== "" &&
        addressKey(input.address) === addressKey(restaurant.address),
    });
  };
  for (const url of input.urls) {
    const key = tryNormalizeUrl(url.trim());
    const match = key ? await repository.restaurants.findByNormalizedUrl(key) : null;
    if (match) add(match, "url");
  }
  for (const match of await repository.restaurants.findByName(input.name)) add(match, "name");
  return [...found.values()].sort(
    (a, b) =>
      Number(b.reason === "url") - Number(a.reason === "url") ||
      Number(b.sameAddress) - Number(a.sameAddress) ||
      a.restaurant.createdAt.localeCompare(b.restaurant.createdAt),
  );
}

function addressKey(address: string | undefined): string {
  return (address ?? "")
    .normalize("NFKC")
    .replace(/^〒?\s*\d{3}-?\d{4}/, "")
    .replace(/丁目|番地|番|号/g, "-")
    .replace(/[\s‐‑–—－ー-]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

export interface AppendParams {
  /** 確認画面で見せた時点の店。以後に変わっていれば止める。 */
  target: Restaurant;
  plan: AppendPlan;
  /** 写真が競合したときに、新しい写真を表紙にするか。どちらでも両方の写真が残る。 */
  replaceImage?: boolean;
  /** 追記元の下書き。keepDraft が true なら残す。 */
  draft?: Draft;
  keepDraft?: boolean;
}

/** 既存の店へ追記する (D7)。訪問・評価・所属・登録日は変えない。 */
export async function appendToRestaurant(
  repository: LocalSqliteRepository,
  { target, plan, replaceImage = false, draft, keepDraft = false }: AppendParams,
): Promise<Restaurant> {
  return repository.transaction(async () => {
    const current = await repository.restaurants.findById(target.id);
    if (!current || current.updatedAt !== target.updatedAt) throw new RestaurantConflictError();
    if (draft) {
      if (keepDraft) {
        const existing = await repository.drafts.findById(draft.id);
        if (!existing) throw new DraftConflictError("missing");
      } else {
        await repository.drafts.consume(draft.id, draft.updatedAt);
      }
    }

    const urls = [current.sourceUrl, ...(current.extraUrls ?? []), ...plan.newUrls].filter(
      (url): url is string => !!url,
    );
    const photos = mergePhotos(current.photos ?? [], plan.newPhotos);
    await repository.restaurants.update(target.id, {
      ...(plan.newUrls.length > 0 ? { sourceUrl: urls[0], extraUrls: urls.slice(1) } : {}),
      ...(plan.memo ? { memo: plan.memo } : {}),
      ...(plan.address ? { address: plan.address } : {}),
      ...(plan.phone ? { phone: plan.phone } : {}),
      ...(plan.nickname ? { nickname: plan.nickname } : {}),
      ...(plan.emoji ? { emoji: plan.emoji } : {}),
      ...(plan.urlLabels ? { urlLabels: plan.urlLabels } : {}),
      ...(plan.newPhotos.length > 0
        ? { photos: replaceImage ? coverFirst(photos, plan.newPhotos[0].uri) : photos }
        : {}),
    });
    const merged = (labels: { id: string }[], added: string[]) =>
      unique([...labels.map((label) => label.id), ...added]);
    if (plan.tagIds.length > 0) {
      await repository.tags.setRestaurantTags(target.id, merged(current.tags, plan.tagIds));
    }
    if (plan.genreIds.length > 0) {
      await repository.genres.setRestaurantGenres(target.id, merged(current.genres, plan.genreIds));
    }
    if (plan.areaIds.length > 0) {
      await repository.areas.setRestaurantAreas(target.id, merged(current.areas, plan.areaIds));
    }
    return requireRestaurant(repository, target.id);
  });
}

async function requireRestaurant(repository: LocalSqliteRepository, id: string): Promise<Restaurant> {
  const restaurant = await repository.restaurants.findById(id);
  if (!restaurant) throw new RestaurantConflictError();
  return restaurant;
}

function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}
