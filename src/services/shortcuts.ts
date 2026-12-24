import type { LocalSqliteRepository } from "@/data/sqlite/localRepository";
import type { CandidateFilter } from "@/domain/models";
import { shortcutNeedsFix, toCandidateFilter, type Shortcut } from "@/domain/shortcuts";

/** ショートカットを押したときの行き先 (docs/specs/follow-up/registration-and-search.md UX03)。 */
export type ShortcutPlan =
  | { kind: "needsFix" }
  | { kind: "list" }
  | {
      kind: "gacha";
      filter: CandidateFilter;
      /** 検索する文字がある条件では、いま一致する店の中だけから引く。 */
      restaurantIds?: string[];
      /** 0件なら抽選を始めず、条件の画面で止まる。 */
      autoStart: boolean;
    };

/** 一致する店は、作ったときではなく実行したときのデータで決める。いまのリストとは AND になる。 */
export async function planShortcut(
  repository: Pick<LocalSqliteRepository, "restaurants" | "tags" | "genres" | "areas" | "pins">,
  shortcut: Shortcut,
): Promise<ShortcutPlan> {
  const [tags, genres, areas, pins] = await Promise.all([
    repository.tags.listTags(),
    repository.genres.listGenres(),
    repository.areas.listAreas(),
    repository.pins.listTypes(),
  ]);
  if (shortcutNeedsFix(shortcut, { tags, genres, areas, pins })) return { kind: "needsFix" };
  if (shortcut.target === "list") return { kind: "list" };
  const filter = toCandidateFilter(shortcut.criteria);
  const restaurantIds = shortcut.criteria.nameQuery
    ? (await repository.restaurants.search(shortcut.criteria)).map(({ id }) => id)
    : undefined;
  const count = await repository.restaurants.countCandidates(filter, { restaurantIds });
  return { kind: "gacha", filter, restaurantIds, autoStart: count > 0 };
}
