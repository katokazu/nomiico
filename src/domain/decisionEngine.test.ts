import {
  buildSwipeQueue,
  rankingPoints,
  rerollPick,
  tallyWinners,
  uniformPick,
  weightedRandomPick,
} from "./decisionEngine";
import type { ScoredRestaurant } from "./scoring";
import type { Restaurant } from "./models";

function makeRestaurant(id: string): Restaurant {
  return {
    id,
    name: id,
    sourceType: "manual",
    desireLevel: 3,
    favoriteLevel: 0,
    personalRating: 0,
    hallOfFame: false,
    visited: false,
    visitCount: 0,
    archived: false,
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeScored(id: string, score: number): ScoredRestaurant {
  return {
    restaurant: makeRestaurant(id),
    score,
    contributions: { desire: 0, age: 0, unseen: 0, context: 0, novelty: 0 },
  };
}

describe("weightedRandomPick", () => {
  it("picks proportionally to score using the injected rng", () => {
    const scored = [makeScored("low", 10), makeScored("high", 90)];

    expect(weightedRandomPick(scored, () => 0.05).restaurant.id).toBe("low");
    expect(weightedRandomPick(scored, () => 0.5).restaurant.id).toBe("high");
  });

  it("falls back to uniform selection when all scores are zero", () => {
    const scored = [makeScored("a", 0), makeScored("b", 0)];
    expect(weightedRandomPick(scored, () => 0.9).restaurant.id).toBe("b");
  });
});

describe("rerollPick", () => {
  it("decays the previous pick so it is less likely to repeat", () => {
    const scored = [makeScored("previous", 50), makeScored("other", 50)];
    // 減衰後: previous=10, other=50 → 合計60。rng=0.2 → threshold=12 → previousを消費しきれず次へ。
    expect(rerollPick(scored, "previous", () => 0.2).restaurant.id).toBe("other");
  });
});

describe("buildSwipeQueue", () => {
  it("orders by score descending and truncates to the limit", () => {
    const scored = [makeScored("mid", 50), makeScored("high", 90), makeScored("low", 10)];

    const queue = buildSwipeQueue(scored, 2);

    expect(queue.map((r) => r.id)).toEqual(["high", "mid"]);
  });

  it("returns all candidates when the pool is smaller than the limit", () => {
    const scored = [makeScored("a", 10), makeScored("b", 20)];
    expect(buildSwipeQueue(scored, 10)).toHaveLength(2);
  });
});

describe("uniformPick", () => {
  it("selects by index proportional to rng", () => {
    const restaurants = [makeRestaurant("a"), makeRestaurant("b"), makeRestaurant("c")];
    expect(uniformPick(restaurants, () => 0.9).id).toBe("c");
  });
});

describe("rankingPoints", () => {
  it("awards 3/2/1 to the top three ranks and 0 beyond", () => {
    expect([0, 1, 2, 3].map(rankingPoints)).toEqual([3, 2, 1, 0]);
  });
});

describe("tallyWinners", () => {
  it("returns the single candidate with the highest tally", () => {
    const winners = tallyWinners([
      { restaurantId: "a", tally: 1 },
      { restaurantId: "b", tally: 3 },
      { restaurantId: "c", tally: 2 },
    ]);
    expect(winners).toEqual(["b"]);
  });

  it("returns all tied candidates when the top tally is shared", () => {
    const winners = tallyWinners([
      { restaurantId: "a", tally: 2 },
      { restaurantId: "b", tally: 2 },
      { restaurantId: "c", tally: 1 },
    ]);
    expect(winners).toEqual(["a", "b"]);
  });

  it("returns an empty array for no candidates", () => {
    expect(tallyWinners([])).toEqual([]);
  });
});
