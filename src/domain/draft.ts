import type { Draft, DraftForm, SaveDraftInput } from "./models";
import { clampFocus, parsePhotos } from "./photos";
import { parseUrlLabels } from "./urlLabels";
import { hostOf, isHttpUrl, tryNormalizeUrl, uniqueUrls } from "./urlNormalize";

/**
 * とりあえず保存した下書きの純粋な規則 (docs/specs/drafts.md)。
 */

/** 保存・確定の対象になる下書きが、消えたか別の画面で更新されていた。 */
export class DraftConflictError extends Error {
  constructor(readonly reason: "missing" | "updated") {
    super(
      reason === "missing"
        ? "この下書きはすでに登録または削除されています。"
        : "この下書きは別の画面で更新されています。開き直してください。",
    );
    this.name = "DraftConflictError";
  }
}

/** 空の下書きは作らない。 */
export class EmptyDraftError extends Error {
  constructor() {
    super("メモ・画像・URLのどれかを入れてください。");
    this.name = "EmptyDraftError";
  }
}

export function isEmptyDraftForm(form: DraftForm | undefined): boolean {
  if (!form) return true;
  return !Object.entries(form).some(([key, value]) => {
    if (key === "version" || value === undefined || value === false) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    // 行きたい度の3と個人的評価の0は初期値なので、入力とはみなさない。
    if (key === "desireLevel") return value !== 3;
    if (key === "personalRating") return value !== 0;
    // 写真があるときの付随情報で、これだけでは中身にならない。
    if (key === "coverFocus") return false;
    return true;
  });
}

/** 前後の空白を除いたメモ・HTTP(S)のURL・画像・入力途中のフォームのどれかがあるか。 */
export function hasDraftContent(
  input: Pick<SaveDraftInput, "memo" | "imageUri" | "urls" | "form">,
): boolean {
  return (
    (input.memo ?? "").trim().length > 0 ||
    !!input.imageUri ||
    (input.urls ?? []).some((url) => isHttpUrl(url)) ||
    !isEmptyDraftForm(input.form)
  );
}

/** URL欄の値を保存用に整える。HTTP(S)として扱えないものは invalid に分け、黙って捨てない。 */
export function splitDraftUrls(inputs: string[]): { urls: string[]; invalid: string[] } {
  const trimmed = inputs.map((value) => value.trim()).filter((value) => value.length > 0);
  return {
    urls: uniqueUrls(trimmed.filter(isHttpUrl)),
    invalid: trimmed.filter((value) => !isHttpUrl(value)),
  };
}

/** 一覧の1行目に出す見出し。 */
export function draftTitle(draft: Pick<Draft, "memo" | "urls" | "imageUri" | "form">): string {
  const name = draft.form?.name?.trim();
  if (name) return name;
  const firstLine = (draft.memo ?? "")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine) return firstLine;
  if (draft.urls.length > 0) return hostOf(draft.urls[0]) ?? draft.urls[0];
  if (draft.imageUri) return "画像のメモ";
  return "入力途中のお店";
}

/** 復元時の照合用。同じIDの下書きの中身が同じかを、画像の実体を除いて比べる。 */
export function draftFingerprint(
  draft: Pick<Draft, "memo" | "urls" | "form"> & { hasImage: boolean },
): string {
  const labels = (items: { name: string }[] | undefined) => (items ?? []).map((item) => item.name).sort();
  const form = draft.form;
  return JSON.stringify([
    (draft.memo ?? "").trim(),
    draft.urls.map((url) => tryNormalizeUrl(url) ?? url),
    draft.hasImage,
    isEmptyDraftForm(form)
      ? null
      : [
          form!.name ?? "",
          form!.address ?? "",
          form!.phone ?? "",
          form!.priceRange ?? "",
          form!.desireLevel ?? 3,
          form!.personalRating ?? 0,
          !!form!.favorite,
          !!form!.hallOfFame,
          !!form!.visited,
          labels(form!.genres),
          labels(form!.areas),
          labels(form!.tags),
          labels(form!.lists),
          form!.nickname ?? "",
          form!.emoji ?? "",
          Object.entries(form!.urlLabels ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)),
        ],
  ]);
}

const FORM_TEXT_KEYS = ["name", "address", "phone", "priceRange", "nickname", "emoji"] as const;
const FORM_FLAG_KEYS = ["favorite", "hallOfFame", "visited"] as const;
const FORM_LABEL_KEYS = ["genres", "areas", "tags", "lists"] as const;

/** 保存済み・取り込んだJSONを検証してフォームに戻す。知らない版や壊れた値は捨てる。 */
export function parseDraftForm(value: unknown): DraftForm | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const source = value as Record<string, unknown>;
  if (source.version !== 1) return undefined;
  const form: DraftForm = { version: 1 };
  for (const key of FORM_TEXT_KEYS) {
    if (typeof source[key] === "string") form[key] = source[key] as string;
  }
  for (const key of FORM_FLAG_KEYS) {
    if (typeof source[key] === "boolean") form[key] = source[key] as boolean;
  }
  const rating = (raw: unknown, min: number) =>
    typeof raw === "number" && Number.isInteger(raw) && raw >= min && raw <= 5 ? raw : undefined;
  form.desireLevel = rating(source.desireLevel, 1);
  form.personalRating = rating(source.personalRating, 0);
  for (const key of FORM_LABEL_KEYS) {
    if (!Array.isArray(source[key])) continue;
    form[key] = (source[key] as unknown[]).filter(
      (item): item is { id: string; name: string } =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { name?: unknown }).name === "string",
    );
  }
  const urlLabels = parseUrlLabels(source.urlLabels);
  if (urlLabels) form.urlLabels = urlLabels;
  const photos = parsePhotos(source.photos);
  if (photos.length > 0) form.photos = photos;
  if (typeof source.coverFocus === "object" && source.coverFocus !== null) {
    const { focusX, focusY } = source.coverFocus as Record<string, unknown>;
    form.coverFocus = { focusX: clampFocus(focusX), focusY: clampFocus(focusY) };
  }
  return isEmptyDraftForm(form) && !form.coverFocus ? undefined : form;
}

/** 画像を運べない形式(CSV)で渡すフォーム。端末内のファイルの場所も含めない。 */
export function withoutPhotos(form: DraftForm | undefined): DraftForm | undefined {
  if (!form) return undefined;
  const rest = { ...form };
  delete rest.photos;
  delete rest.coverFocus;
  return isEmptyDraftForm(rest) ? undefined : rest;
}
