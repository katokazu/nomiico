import type { Restaurant } from "./models";
import { NORMAL_PIN_ID, type PinRelease } from "./pins";

/**
 * 選んだ店の一括編集 (docs/specs/follow-up/registration-and-search.md UX08)。
 * 変更前と変更後の両方を持ち、確定時に「変更前」がいまの内容と同じかを確かめる。取り消しは逆向きに当てる。
 */
export type BulkLabelMode = "add" | "replace" | "remove";

export interface BulkLabelEdit {
  mode: BulkLabelMode;
  /** replace で空なら、すべて外す。 */
  ids: string[];
}

/** 渡した項目だけを変える。 */
export interface BulkEdit {
  genres?: BulkLabelEdit;
  tags?: BulkLabelEdit;
  areas?: BulkLabelEdit;
  /** 固定リストへは追加だけができる。 */
  lists?: { mode: "add"; ids: string[] };
  /** null は「指定なし」に戻す。 */
  priceRange?: string | null;
  desireLevel?: number;
  visited?: boolean;
  pins?: { mode: "add" | "remove"; ids: string[]; release: PinRelease };
}

export interface BulkPin {
  pinId: string;
  pinnedAt: string;
  release: PinRelease;
}

/** 一括編集で変わりうる値。並びに左右されないよう、ID は並べ替えて持つ。 */
export interface BulkState {
  genreIds: string[];
  tagIds: string[];
  areaIds: string[];
  listIds: string[];
  priceRange: string | null;
  desireLevel: number;
  visited: boolean;
  pins: BulkPin[];
}

export interface BulkChange {
  id: string;
  name: string;
  before: BulkState;
  after: BulkState;
}

export type BulkField = keyof BulkState;
export const BULK_FIELDS: BulkField[] = [
  "genreIds",
  "tagIds",
  "areaIds",
  "priceRange",
  "desireLevel",
  "pins",
  "visited",
  "listIds",
];

export function toBulkState(restaurant: Restaurant): BulkState {
  const ids = (labels: { id: string }[]) => labels.map(({ id }) => id).sort();
  const pins: BulkPin[] = (restaurant.pins ?? []).map(({ type, pinnedAt, release }) => ({
    pinId: type.id,
    pinnedAt,
    release: toRelease(release),
  }));
  if (restaurant.pinnedAt) {
    pins.push({
      pinId: NORMAL_PIN_ID,
      pinnedAt: restaurant.pinnedAt,
      release: toRelease(restaurant.pinRelease),
    });
  }
  return {
    genreIds: ids(restaurant.genres),
    tagIds: ids(restaurant.tags),
    areaIds: ids(restaurant.areas),
    listIds: ids(restaurant.lists),
    priceRange: restaurant.priceRange ?? null,
    desireLevel: restaurant.desireLevel,
    visited: restaurant.visited,
    pins: sortPins(pins),
  };
}

export function sameBulkState(a: BulkState, b: BulkState): boolean {
  return BULK_FIELDS.every((field) => sameField(a, b, field));
}

export function sameField(a: BulkState, b: BulkState, field: BulkField): boolean {
  return JSON.stringify(a[field]) === JSON.stringify(b[field]);
}

export function applyBulkEdit(state: BulkState, edit: BulkEdit, now: string): BulkState {
  return {
    genreIds: editIds(state.genreIds, edit.genres),
    tagIds: editIds(state.tagIds, edit.tags),
    areaIds: editIds(state.areaIds, edit.areas),
    listIds: editIds(state.listIds, edit.lists),
    priceRange: edit.priceRange === undefined ? state.priceRange : edit.priceRange,
    desireLevel: edit.desireLevel ?? state.desireLevel,
    visited: edit.visited ?? state.visited,
    pins: editPins(state.pins, edit.pins, now),
  };
}

/** 実際に内容が変わる店だけを返す。 */
export function planBulkEdit(restaurants: Restaurant[], edit: BulkEdit, now: string): BulkChange[] {
  return restaurants.flatMap((restaurant) => {
    const before = toBulkState(restaurant);
    const after = applyBulkEdit(before, edit, now);
    return sameBulkState(before, after)
      ? []
      : [{ id: restaurant.id, name: restaurant.name, before, after }];
  });
}

export function reverseBulkChanges(changes: BulkChange[]): BulkChange[] {
  return changes.map((change) => ({ ...change, before: change.after, after: change.before }));
}

/** 項目ごとに、内容が変わる店の数。 */
export function countBulkChanges(changes: BulkChange[]): { field: BulkField; count: number }[] {
  return BULK_FIELDS.map((field) => ({
    field,
    count: changes.filter(({ before, after }) => !sameField(before, after, field)).length,
  })).filter(({ count }) => count > 0);
}

/** 何も選んでいない項目は「変更しない」とみなす。 */
export function isEmptyBulkEdit(edit: BulkEdit): boolean {
  const noIds = (item?: { mode: string; ids: string[] }) =>
    !item || (item.mode !== "replace" && item.ids.length === 0);
  return (
    noIds(edit.genres) &&
    noIds(edit.tags) &&
    noIds(edit.areas) &&
    noIds(edit.lists) &&
    noIds(edit.pins) &&
    edit.priceRange === undefined &&
    edit.desireLevel === undefined &&
    edit.visited === undefined
  );
}

function editIds(current: string[], edit?: { mode: BulkLabelMode; ids: string[] }): string[] {
  if (!edit) return current;
  if (edit.mode === "remove") return current.filter((id) => !edit.ids.includes(id));
  return [...new Set(edit.mode === "add" ? [...current, ...edit.ids] : edit.ids)].sort();
}

function editPins(current: BulkPin[], edit: BulkEdit["pins"], now: string): BulkPin[] {
  if (!edit) return current;
  if (edit.mode === "remove") return current.filter(({ pinId }) => !edit.ids.includes(pinId));
  const release = toRelease(edit.release);
  return sortPins([
    ...current.map((pin) => (edit.ids.includes(pin.pinId) ? { ...pin, release } : pin)),
    ...edit.ids
      .filter((id) => !current.some(({ pinId }) => pinId === id))
      .map((pinId) => ({ pinId, pinnedAt: now, release })),
  ]);
}

/** 比べるときに、キーの順や undefined の有無で違いが出ないようにそろえる。 */
function toRelease(release: PinRelease | undefined): PinRelease {
  const { kind, expiresAt } = release ?? { kind: "manual" };
  return expiresAt ? { kind, expiresAt } : { kind };
}

function sortPins(pins: BulkPin[]): BulkPin[] {
  return [...pins].sort((a, b) => a.pinId.localeCompare(b.pinId));
}

/** 確認してから確定するまでに、対象の店が変わった・消えた。 */
export class BulkEditStaleError extends Error {
  constructor(readonly names: string[]) {
    super(`bulk edit target changed: ${names.length}`);
    this.name = "BulkEditStaleError";
  }
}
