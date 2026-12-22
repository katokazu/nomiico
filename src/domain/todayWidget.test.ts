import type { Restaurant } from "./models";
import { pickTodaysOne } from "./todayPick";
import { buildTodayWidgetState } from "./todayWidget";

/** docs/specs/widget.md #表示内容 を検証する。 */

const NOW = new Date("2026-12-23T03:00:00.000Z");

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

const POOL = Array.from({ length: 8 }, (_, i) => makeRestaurant({ id: `r${i}` }));
const KYOTO = { id: "list-kyoto", name: "京都旅行" };

describe("buildTodayWidgetState", () => {
  it("shows the Pro upsell when not Pro, without picking", () => {
    expect(buildTodayWidgetState({ isPro: false, pool: POOL, activeList: null, now: NOW })).toEqual({
      kind: "locked",
    });
  });

  it("picks the same restaurant as the home screen (same seed and list)", () => {
    const home = pickTodaysOne(POOL, NOW, KYOTO.id);
    const widget = buildTodayWidgetState({ isPro: true, pool: POOL, activeList: KYOTO, now: NOW });
    expect(home.kind).toBe("picked");
    expect(widget.kind).toBe("picked");
    if (home.kind === "picked" && widget.kind === "picked") {
      expect(widget.name).toBe(home.pick.restaurant.name);
      expect(widget.listName).toBe("京都旅行");
    }
  });

  it("joins the first genre and area as meta", () => {
    const restaurant = makeRestaurant({
      id: "only",
      hallOfFame: true,
      desireLevel: 5,
      genres: [
        { id: "g1", name: "焼鳥", isSystem: false },
        { id: "g2", name: "居酒屋", isSystem: false },
      ],
      areas: [{ id: "a1", name: "渋谷", isSystem: false }],
    });
    const widget = buildTodayWidgetState({
      isPro: true,
      pool: [restaurant],
      activeList: null,
      now: NOW,
    });
    expect(widget).toEqual({
      kind: "picked",
      name: "店-only",
      meta: "焼鳥・渋谷",
      desireLevel: 5,
      hallOfFame: true,
      listName: undefined,
    });
  });

  it("reports an empty pool with the list name", () => {
    expect(buildTodayWidgetState({ isPro: true, pool: [], activeList: KYOTO, now: NOW })).toEqual({
      kind: "empty",
      listName: "京都旅行",
    });
  });

  it("reports when every candidate was already suggested today", () => {
    const skipped = POOL.map((r) => ({ ...r, lastSuggestedAt: NOW.toISOString() }));
    expect(
      buildTodayWidgetState({ isPro: true, pool: skipped, activeList: null, now: NOW }).kind,
    ).toBe("exhausted");
  });
});
