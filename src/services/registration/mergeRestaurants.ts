import type { LocalSqliteRepository } from "@/data/sqlite";
import { mergePatch, planMerge, unusedPhoto, type MergeChoices } from "@/domain/mergePlan";
import type { Restaurant } from "@/domain/models";

import { RestaurantConflictError } from "./registration";

/** 抽選の途中にどちらかの店が入っている。先に抽選をやめるかを本人に確認する。 */
export class ActiveDecisionError extends Error {
  constructor() {
    super("このお店が入った抽選が途中です。");
    this.name = "ActiveDecisionError";
  }
}

export interface MergeParams {
  /** 確認画面で見せた時点の2店。以後に変わっていれば止める。 */
  keep: Restaurant;
  drop: Restaurant;
  choices: MergeChoices;
  /** 履歴のない訪問回数(CSV 由来など)を、まとめたあとも足して残すか。 */
  keepUnrecordedVisits: boolean;
  /** 途中の抽選をやめて続けることに同意したか。 */
  cancelActive?: boolean;
}

/** 記録の件数より多い分の訪問回数。CSV から復元した店などで生じる。 */
export function unrecordedVisitCount(restaurant: Restaurant, recordedVisits: number): number {
  return Math.max(0, restaurant.visitCount - recordedVisits);
}

/**
 * 登録済みの2店をまとめる (docs/specs/save-and-browse.md A3)。
 * 途中で失敗したら全部を元に戻す。選ばなかった写真は「あとで整理」に残す。
 */
export async function mergeRestaurants(
  repository: LocalSqliteRepository,
  { keep, drop, choices, keepUnrecordedVisits, cancelActive = false }: MergeParams,
): Promise<Restaurant> {
  return repository.transaction(async () => {
    for (const shown of [keep, drop]) {
      const current = await repository.restaurants.findById(shown.id);
      if (!current || current.updatedAt !== shown.updatedAt) throw new RestaurantConflictError();
    }
    const active = await repository.merges.findActiveSessionIds([keep.id, drop.id]);
    if (active.length > 0 && !cancelActive) throw new ActiveDecisionError();
    for (const id of active) await repository.decisions.cancel(id);

    const unrecorded = keepUnrecordedVisits
      ? unrecordedVisitCount(keep, (await repository.merges.getReferences(keep.id)).visits) +
        unrecordedVisitCount(drop, (await repository.merges.getReferences(drop.id)).visits)
      : 0;
    const plan = planMerge(keep, drop);
    const photo = unusedPhoto(keep, drop, plan, choices);
    if (photo) {
      await repository.drafts.create({
        memo: `「${photo.from}」をまとめたときに選ばなかった写真`,
        imageUri: photo.uri,
        urls: [],
      });
    }
    await repository.merges.absorb(keep.id, drop.id, unrecorded);
    return repository.restaurants.update(keep.id, mergePatch(keep, drop, plan, choices));
  });
}
