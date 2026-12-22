import type { Restaurant, RestaurantList } from "./models";
import { pickTodaysOne } from "./todayPick";

/**
 * ホーム画面ウィジェット「今日の一店」に出す内容 (docs/specs/widget.md #表示内容)。
 * I/O を持たない純関数。抽選はホームと同じ pickTodaysOne(日付 + いまのリストのシード)で行い、
 * ホームとウィジェットで違う店が出ないようにする。
 */
export type TodayWidgetState =
  /** Pro でない。Pro の案内を出す。 */
  | { kind: "locked" }
  /** 候補がない(保存ゼロ、または選んでいるリストが空)。 */
  | { kind: "empty"; listName?: string }
  /** 今日の候補をスキップし尽くした。 */
  | { kind: "exhausted"; listName?: string }
  | {
      kind: "picked";
      name: string;
      /** ジャンル・エリアを 1 つずつ「・」でつないだもの。どちらも無ければ undefined。 */
      meta?: string;
      desireLevel: number;
      hallOfFame: boolean;
      listName?: string;
    }
  /** 読み込みに失敗した。アプリを開いて確かめてもらう。 */
  | { kind: "error" };

export interface TodayWidgetInput {
  isPro: boolean;
  /** ホームと同じ候補プール(いまのリストで絞り込み済み、未アーカイブ)。 */
  pool: Restaurant[];
  /** いま選んでいるリスト。null = 「すべて」。 */
  activeList: RestaurantList | null;
  now: Date;
}

export function buildTodayWidgetState(input: TodayWidgetInput): TodayWidgetState {
  if (!input.isPro) return { kind: "locked" };
  const listName = input.activeList?.name;
  const result = pickTodaysOne(input.pool, input.now, input.activeList?.id);
  if (result.kind === "empty") return { kind: "empty", listName };
  if (result.kind === "exhausted") return { kind: "exhausted", listName };
  const restaurant = result.pick.restaurant;
  const metaParts = [restaurant.genres[0]?.name, restaurant.areas[0]?.name].filter(
    (part): part is string => !!part,
  );
  return {
    kind: "picked",
    name: restaurant.name,
    meta: metaParts.length > 0 ? metaParts.join("・") : undefined,
    desireLevel: restaurant.desireLevel,
    hallOfFame: restaurant.hallOfFame,
    listName,
  };
}
