import { and, eq, isNull, type SQL } from "drizzle-orm";

import { restaurants, visits } from "./schema";

/**
 * 通常の画面・集計・抽選で読んでよい行の条件 (docs/adr/follow-up/0002-trash-and-restore.md)。
 * ゴミ箱の店と訪問を取りこぼさず外すため、所有者での絞り込みは必ずこの関数を通す。
 * ゴミ箱の行も要るのは、画像の参照判定・店舗の統合・ゴミ箱の画面だけ。
 */
export function liveRestaurant(ownerId: string): SQL {
  return and(eq(restaurants.ownerId, ownerId), isNull(restaurants.deletedAt))!;
}

export function liveVisit(ownerId: string): SQL {
  return and(eq(visits.ownerId, ownerId), isNull(visits.deletedAt))!;
}
