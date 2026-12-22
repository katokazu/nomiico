import type { Restaurant } from "./models";
import { isSameLocalDay, localDateKey, pickTodaysOne } from "./todayPick";

/** docs/specs/home-and-decision-ux.md #ホーム(今日の一店) の抽選要件を検証する。 */

const NOW = new Date("2026-07-02T03:00:00.000Z");

function makeRestaurant(overrides: Partial<Restaurant> & { id: string }): Restaurant {
  return {
    name: `店-${overrides.id}`,
    sourceType: "manual",
    desireLevel: 3,
    favorite: false,
    personalRating: 0,
    hallOfFame: false,
    visited: false,
    visitCount: 0,
    archived: false,
    tags: [],
    genres: [],
    areas: [],
    lists: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("pickTodaysOne", () => {
  it("returns empty on cold start (no saved restaurants)", () => {
    expect(pickTodaysOne([], NOW)).toEqual({ kind: "empty" });
  });

  it("returns exhausted when every candidate was already suggested today", () => {
    const candidates = [
      makeRestaurant({ id: "a", lastSuggestedAt: NOW.toISOString() }),
      makeRestaurant({ id: "b", lastSuggestedAt: NOW.toISOString() }),
    ];

    expect(pickTodaysOne(candidates, NOW)).toEqual({ kind: "exhausted", poolCount: 2 });
  });

  it("excludes candidates suggested today but keeps them in the pool count", () => {
    const skippedToday = makeRestaurant({ id: "skipped", lastSuggestedAt: NOW.toISOString() });
    const fresh = makeRestaurant({ id: "fresh" });

    const result = pickTodaysOne([skippedToday, fresh], NOW);
    expect(result.kind).toBe("picked");
    if (result.kind === "picked") {
      expect(result.pick.restaurant.id).toBe("fresh");
      expect(result.poolCount).toBe(2);
    }
  });

  it("keeps candidates suggested on a previous day in the draw", () => {
    const suggestedYesterday = makeRestaurant({
      id: "yesterday",
      lastSuggestedAt: "2026-07-01T10:00:00.000Z",
    });

    const result = pickTodaysOne([suggestedYesterday], NOW);
    expect(result.kind).toBe("picked");
  });

  it("returns the same pick for the same day and pool (1日1店)", () => {
    const candidates = ["a", "b", "c", "d", "e"].map((id) =>
      makeRestaurant({ id, desireLevel: 1 + (id.charCodeAt(0) % 5) }),
    );

    const first = pickTodaysOne(candidates, NOW);
    const second = pickTodaysOne(candidates, new Date(NOW.getTime() + 60_000));
    expect(first.kind).toBe("picked");
    if (first.kind === "picked" && second.kind === "picked") {
      expect(second.pick.restaurant.id).toBe(first.pick.restaurant.id);
    }
  });

  it("keeps the daily pick per list context (docs/specs/lists.md)", () => {
    const candidates = Array.from({ length: 12 }, (_, i) => makeRestaurant({ id: `r${i}` }));
    const pickId = (key?: string) => {
      const result = pickTodaysOne(candidates, NOW, key);
      return result.kind === "picked" ? result.pick.restaurant.id : null;
    };
    // 同じリストに戻れば同じ店。「すべて」(省略)は従来どおり日付だけのシード。
    expect(pickId("list-a")).toBe(pickId("list-a"));
    expect(pickId(undefined)).toBe(pickId(undefined));
    // リストごとに別の抽選になる(どれか 1 つでも違えば、シードにリストが効いている)。
    const keys = ["list-a", "list-b", "list-c", "list-d", "list-e"];
    expect(new Set(keys.map((key) => pickId(key))).size).toBeGreaterThan(1);
  });
});

describe("isSameLocalDay / localDateKey", () => {
  it("treats a timestamp on the same local day as today", () => {
    expect(isSameLocalDay(NOW.toISOString(), NOW)).toBe(true);
  });

  it("treats a timestamp on another day as not today", () => {
    expect(isSameLocalDay("2026-07-01T03:00:00.000Z", NOW)).toBe(false);
  });

  it("builds a zero-padded local date key", () => {
    expect(localDateKey(new Date(2026, 6, 2))).toBe("2026-07-02");
  });
});
