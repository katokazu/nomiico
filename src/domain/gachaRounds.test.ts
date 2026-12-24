import type { Restaurant } from "./models";
import {
  currentRound,
  exclude,
  reroll,
  rerollBlock,
  restoreExcluded,
  showRound,
  startRounds,
  toggleKeep,
  type GachaRounds,
} from "./gachaRounds";
import type { ScoredRestaurant } from "./scoring";

/** 抽選の偏りに頼らず、どの乱数でも成り立つことを確かめるための固定乱数。 */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647;
  };
}

function pool(...ids: string[]): ScoredRestaurant[] {
  return ids.map((id) => ({ restaurant: { id } as Restaurant, score: 10 }) as ScoredRestaurant);
}

function at(ids: string[], keptIds: string[] = [], excludedIds: string[] = []): GachaRounds {
  return { rounds: [{ ids, keptIds }], current: 0, excludedIds };
}

const ids = (state: GachaRounds) => currentRound(state).ids;

describe("gachaRounds", () => {
  const cases = [1, 2, 3, 4, 5, 6].flatMap((size) => [1, 2, 3, 4, 5].map((count) => [size, count]));
  it.each(cases)("母数%i件から%i件を、重複なく・固定位置を保って引き直す", (size, count) => {
    const scored = pool(...["A", "B", "C", "D", "E", "F"].slice(0, size));
    for (let seed = 1; seed <= 40; seed += 1) {
      const rng = seeded(seed);
      let state = startRounds(scored, count, rng);
      expect(ids(state)).toHaveLength(Math.min(count, size));
      const kept = ids(state)[0];
      state = toggleKeep(state, kept);
      for (let turn = 0; turn < 4; turn += 1) {
        const before = ids(state);
        state = reroll(state, scored, rng);
        expect(new Set(ids(state)).size).toBe(ids(state).length);
        expect(ids(state)[0]).toBe(kept);
        if (size <= count || count === 1) expect(ids(state)).toEqual(before);
        else expect(ids(state)).not.toEqual(before);
      }
    }
  });

  it("代わりが足りれば、出ている店を避けて引く", () => {
    const next = reroll(at(["A", "B", "C"], ["A"]), pool("A", "B", "C", "D", "E"), seeded(3));
    expect(ids(next)[0]).toBe("A");
    expect([...ids(next).slice(1)].sort()).toEqual(["D", "E"]);
  });

  it("代わりが1店だけなら、残りの枠は元の店で埋める", () => {
    const next = reroll(at(["A", "B", "C"], ["A"]), pool("A", "B", "C", "D"), seeded(3));
    expect(ids(next)).toEqual(["A", "D", "C"]);
  });

  it("全部キープ・ほかの候補なしでは引き直さず、理由を返す", () => {
    const allKept = at(["A", "B"], ["A", "B"]);
    expect(rerollBlock(allKept, pool("A", "B", "C"))).toBe("allKept");
    expect(reroll(allKept, pool("A", "B", "C"))).toBe(allKept);
    const noOther = at(["A", "B"], ["A"]);
    expect(rerollBlock(noOther, pool("A", "B"))).toBe("noOther");
    expect(reroll(noOther, pool("A", "B"))).toBe(noOther);
  });

  it("1件モードでも、代わりがあれば直前の店を出さない", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      expect(ids(reroll(at(["A"]), pool("A", "B"), seeded(seed)))).toEqual(["B"]);
    }
  });

  it("除外した店は引かず、枠も先に入れ替える。解除すると戻る", () => {
    const scored = pool("A", "B", "C", "D");
    const state = exclude(at(["A", "B", "C"], ["C"]), "C");
    expect(currentRound(state).keptIds).toEqual([]);
    const next = reroll(state, scored, seeded(5));
    expect(ids(next)).toEqual(["A", "B", "D"]);
    expect(rerollBlock(next, scored)).toBe("noOther");
    expect(rerollBlock(restoreExcluded(next, "C"), scored)).toBeUndefined();
  });

  it("除外した店の代わりが足りないときは、枠を減らす", () => {
    const state = exclude(exclude(at(["A", "B", "C"]), "A"), "B");
    expect(ids(reroll(state, pool("A", "B", "C", "D"), seeded(5)))).toEqual(["D", "C"]);
  });

  it("前の結果は引き直す前の候補・順番・キープのまま。戻って引き直しても履歴は残る", () => {
    const scored = pool("A", "B", "C", "D", "E", "F");
    const first = toggleKeep(at(["A", "B", "C"]), "B");
    const second = reroll(first, scored, seeded(7));
    expect(currentRound(second).from).toBe(0);
    const back = showRound(second, 0);
    expect(currentRound(back)).toEqual({ ids: ["A", "B", "C"], keptIds: ["B"] });
    const third = reroll(back, scored, seeded(9));
    expect(third.rounds).toHaveLength(3);
    expect(third.rounds[1]).toEqual(second.rounds[1]);
    expect(currentRound(third).from).toBe(0);
  });
});
