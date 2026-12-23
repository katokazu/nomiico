import { buildShareCard } from "./shareCard";
import type { WrappedSnapshot } from "./wrapped";

const base: WrappedSnapshot = {
  year: 2026,
  timeZone: "Asia/Tokyo",
  generatedAt: "2026-12-24T00:00:00.000Z",
  asOfDate: "2026-12-24",
  dataLevel: "full",
  review: {
    year: 2026,
    visitCount: 16,
    visitedRestaurantCount: 6,
    newSavedCount: 4,
    firstTimeCount: 5,
    dormantVisited: {
      count: 1,
      items: [{ restaurantId: "a", restaurantName: "秘密の店", waitedDays: 610 }],
    },
    mostVisited: { restaurantId: "b", restaurantName: "常連の店", count: 6 },
    busiestMonth: { month: 5, count: 5 },
    topGenres: [{ id: "g", name: "ラーメン", count: 6 }],
    topAreas: [{ id: "x", name: "自宅の近く", count: 6 }],
    photos: [],
  } as unknown as WrappedSnapshot["review"],
  activeDays: 15,
  dailyVisits: [],
  monthlyVisits: [1, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 1],
  weeklyStreak: { weeks: 5, startWeek: "2026-04-27", endWeek: "2026-05-25" },
  decisions: { decidedCount: 0, byMode: [], decidingTime: null, wentFromDecisionCount: 0 },
  achievements: [],
};

describe("buildShareCard", () => {
  it("店名を載せないとき、店名とエリアはどこにも入らない", () => {
    const text = JSON.stringify(buildShareCard(base, { showNames: false }));
    expect(text).not.toContain("秘密の店");
    expect(text).not.toContain("常連の店");
    expect(text).not.toContain("自宅の近く");
  });

  it("載せるときは、一番長く待った店と一番通った店の名前を入れる", () => {
    const card = buildShareCard(base, { showNames: true });
    expect(card?.hero).toMatchObject({ name: "秘密の店", value: 610, unit: "日越し" });
    expect(card?.lines[0].value).toBe("常連の店 6回");
    expect(card?.litMonths.filter(Boolean)).toHaveLength(3);
  });

  it("眠っていた店・常連・ジャンル・連続が無ければ、作らずに省く", () => {
    const card = buildShareCard(
      {
        ...base,
        asOfDate: null,
        weeklyStreak: null,
        review: {
          ...base.review,
          dormantVisited: { count: 0, items: [] },
          mostVisited: null,
          topGenres: [],
        },
      },
      { showNames: true },
    );
    expect(card?.hero).toMatchObject({ name: null, value: 15, unit: "日" });
    expect(card?.lines).toEqual([]);
    expect(card?.periodLabel).toBe("1月〜12月");
  });

  it("今年の途中は時点を添え、記録が無い年は画像を作らない", () => {
    expect(buildShareCard(base, { showNames: false })?.periodLabel).toBe("12月24日時点");
    expect(buildShareCard({ ...base, dataLevel: "empty" }, { showNames: false })).toBeNull();
  });
});
