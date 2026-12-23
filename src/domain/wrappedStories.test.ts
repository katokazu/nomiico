import type { WrappedSnapshot } from "./wrapped";
import {
  buildWrappedStories,
  formatDuration,
  lockedStories,
  toStorySnapshot,
} from "./wrappedStories";

function snapshot(partial: Partial<WrappedSnapshot> = {}): WrappedSnapshot {
  return {
    year: 2026,
    timeZone: "Asia/Tokyo",
    generatedAt: "2026-12-23T00:00:00.000Z",
    asOfDate: "2026-12-23",
    dataLevel: "full",
    review: {
      year: 2026,
      visitCount: 6,
      visitedRestaurantCount: 5,
      newSavedCount: 8,
      firstTimeCount: 5,
      dormantVisited: {
        count: 1,
        items: [{ restaurantId: "a", restaurantName: "A", waitedDays: 200 }],
      },
      mostVisited: { restaurantId: "b", restaurantName: "B", count: 2 },
      busiestMonth: { month: 5, count: 3 },
      topGenres: [{ id: "g", name: "ラーメン", count: 3 }],
      topAreas: [],
      photos: [
        {
          visitId: "v",
          restaurantId: "a",
          restaurantName: "A",
          photoUri: "file:///a.jpg",
          visitedAt: "2026-05-01T00:00:00.000Z",
        },
      ],
    },
    activeDays: 6,
    dailyVisits: [{ date: "2026-05-01", count: 1 }],
    monthlyVisits: [0, 0, 0, 0, 3, 3, 0, 0, 0, 0, 0, 0],
    weeklyStreak: { weeks: 3, startWeek: "2026-05-04", endWeek: "2026-05-18" },
    decisions: {
      decidedCount: 2,
      byMode: [{ mode: "gacha", count: 2 }],
      decidingTime: { totalMs: 60_000, measuredCount: 2 },
      wentFromDecisionCount: 1,
    },
    achievements: [{ id: "firstVisits", tier: 5, value: 5 }],
    ...partial,
  };
}

describe("buildWrappedStories", () => {
  it("lines up every story when the data supports it", () => {
    expect(buildWrappedStories(snapshot(), true)).toEqual([
      "opening",
      "summary",
      "dormant",
      "calendar",
      "streak",
      "months",
      "labels",
      "regular",
      "decisions",
      "achievements",
      "ending",
    ]);
  });

  it("drops stories the data does not reach", () => {
    const base = snapshot();
    const sparse = snapshot({
      review: {
        ...base.review,
        dormantVisited: { count: 0, items: [] },
        mostVisited: null,
        topGenres: [],
      },
      weeklyStreak: null,
      decisions: { decidedCount: 0, byMode: [], decidingTime: null, wentFromDecisionCount: 0 },
      achievements: [],
    });
    expect(buildWrappedStories(sparse, true)).toEqual([
      "opening",
      "summary",
      "calendar",
      "months",
      "ending",
    ]);
  });

  it("keeps a light year short and an empty year honest", () => {
    expect(buildWrappedStories(snapshot({ dataLevel: "light" }), true)).toEqual([
      "opening",
      "summary",
      "calendar",
      "ending",
    ]);
    expect(buildWrappedStories(snapshot({ dataLevel: "empty" }), true)).toEqual([
      "opening",
      "empty",
    ]);
  });

  it("shows only the free summary and the lock without Pro", () => {
    const light = snapshot({ dataLevel: "light" });
    expect(buildWrappedStories(light, false)).toEqual(["opening", "summary", "locked"]);
    // ロックの案内にも、実際に出せるものだけを並べる。
    expect(lockedStories(light)).toEqual(["calendar"]);
  });
});

describe("toStorySnapshot", () => {
  it("never hands photo paths to the web view", () => {
    expect(toStorySnapshot(snapshot(), true)).toEqual({
      ...snapshot(),
      review: { ...snapshot().review, photos: [] },
    });
  });

  it("strips the locked details without Pro but keeps the free summary", () => {
    const free = toStorySnapshot(snapshot(), false);
    expect(free.review).toMatchObject({
      visitCount: 6,
      visitedRestaurantCount: 5,
      newSavedCount: 8,
      mostVisited: null,
      dormantVisited: { count: 0, items: [] },
    });
    expect(JSON.stringify(free)).not.toContain("ラーメン");
    expect(free.achievements).toEqual([]);
    expect(free.dailyVisits).toEqual([]);
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0秒"],
    [59_999, "59秒"],
    [60_000, "1分"],
    [3_600_000, "1時間"],
    [3_900_000, "1時間5分"],
  ])("formats %d ms", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});
