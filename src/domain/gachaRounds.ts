import { weightedRandomPickMany } from "@/domain/decisionEngine";
import type { ScoredRestaurant } from "@/domain/scoring";

/**
 * ガチャの引き直し・前の結果・今回の履歴・一時除外・キープ
 * (docs/specs/choice-and-visit.md G1〜G4)。I/O を持たない純関数。
 *
 * 結果は引いた順に積み、消さない。戻って引き直しても、それまでの結果は同じガチャの中で見返せる。
 * 除外とキープはこのガチャの間だけのもので、お気に入りや店舗のピン留めとは関係しない。
 */
export interface GachaRound {
  /** 画面に並ぶ順の店舗ID。引き直してもキープした店の位置は動かない。 */
  ids: string[];
  keptIds: string[];
  /** どの結果から引き直したか。「前の結果」で戻る先。初回は undefined。 */
  from?: number;
}

export interface GachaRounds {
  rounds: GachaRound[];
  /** いま表示している結果。 */
  current: number;
  /** 今回だけ除外した店。 */
  excludedIds: string[];
}

export function startRounds(
  scored: ScoredRestaurant[],
  count: number,
  rng: () => number = Math.random,
): GachaRounds {
  const ids = weightedRandomPickMany(scored, count, rng).map((pick) => pick.restaurant.id);
  return { rounds: [{ ids, keptIds: [] }], current: 0, excludedIds: [] };
}

export function currentRound(state: GachaRounds): GachaRound {
  return state.rounds[state.current];
}

export type RerollBlock = "allKept" | "noOther";

/** 引き直せない理由。引き直せるなら undefined。 */
export function rerollBlock(state: GachaRounds, scored: ScoredRestaurant[]): RerollBlock | undefined {
  const round = currentRound(state);
  if (round.ids.every((id) => round.keptIds.includes(id))) return "allKept";
  return freshCandidates(state, scored).length === 0 ? "noOther" : undefined;
}

/** いま並んでいない、引ける店。 */
function freshCandidates(state: GachaRounds, scored: ScoredRestaurant[]): ScoredRestaurant[] {
  const round = currentRound(state);
  return scored.filter(
    ({ restaurant }) =>
      !round.ids.includes(restaurant.id) && !state.excludedIds.includes(restaurant.id),
  );
}

/**
 * キープした店を同じ位置に残し、それ以外を引き直す。いま出ている店は、代わりがあるかぎり出さない。
 * 代わりが足りないときは、足りない枠だけ元の店を残す(除外した店の枠から先に入れ替える)。
 */
export function reroll(
  state: GachaRounds,
  scored: ScoredRestaurant[],
  rng: () => number = Math.random,
): GachaRounds {
  if (rerollBlock(state, scored)) return state;
  const round = currentRound(state);
  const open = round.ids
    .map((id, index) => ({ id, index }))
    .filter(({ id }) => !round.keptIds.includes(id));
  const isExcluded = (id: string) => state.excludedIds.includes(id);
  open.sort((a, b) => Number(isExcluded(b.id)) - Number(isExcluded(a.id)));

  const picks = weightedRandomPickMany(freshCandidates(state, scored), open.length, rng);
  const ids: (string | undefined)[] = [...round.ids];
  open.forEach(({ id, index }, order) => {
    const pick = picks[order];
    ids[index] = pick ? pick.restaurant.id : isExcluded(id) ? undefined : id;
  });
  const next: GachaRound = {
    ids: ids.filter((id): id is string => id !== undefined),
    keptIds: round.keptIds,
    from: state.current,
  };
  return { ...state, rounds: [...state.rounds, next], current: state.rounds.length };
}

/** 過去の結果を、候補・順番・キープごとそのまま表示する。 */
export function showRound(state: GachaRounds, index: number): GachaRounds {
  return state.rounds[index] ? { ...state, current: index } : state;
}

export function toggleKeep(state: GachaRounds, id: string): GachaRounds {
  const round = currentRound(state);
  if (!round.ids.includes(id) || state.excludedIds.includes(id)) return state;
  const keptIds = round.keptIds.includes(id)
    ? round.keptIds.filter((keptId) => keptId !== id)
    : [...round.keptIds, id];
  return {
    ...state,
    rounds: state.rounds.map((item, index) =>
      index === state.current ? { ...item, keptIds } : item,
    ),
  };
}

/** 今回だけ除外する。過去の結果に出ていても選べなくするため、どの結果のキープからも外す。 */
export function exclude(state: GachaRounds, id: string): GachaRounds {
  if (state.excludedIds.includes(id)) return state;
  return {
    ...state,
    excludedIds: [...state.excludedIds, id],
    rounds: state.rounds.map((round) => ({
      ...round,
      keptIds: round.keptIds.filter((keptId) => keptId !== id),
    })),
  };
}

export function restoreExcluded(state: GachaRounds, id: string): GachaRounds {
  return { ...state, excludedIds: state.excludedIds.filter((excluded) => excluded !== id) };
}
