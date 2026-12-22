import type { AnnualReviewSource, AnnualReviewVisit } from "./annualReview";
import {
  buildWrappedSnapshot,
  localDateKey,
  type WrappedDecisionSession,
  type WrappedOptions,
  type WrappedSource,
} from "./wrapped";

/** ローカル時刻の日時を UTC ISO へ。日・週・年の区切りをローカルで扱う前提に合わせる。 */
function local(year: number, month: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

const OPTIONS: WrappedOptions = {
  dormantDays: 90,
  dormantLimit: 3,
  photoLimit: 9,
  now: new Date(2027, 0, 10, 9),
  timeZone: "Asia/Tokyo",
  lightMinVisits: 5,
  decidingMaxMs: 2 * 60 * 60 * 1000,
  streakMinWeeks: 2,
  achievementTiers: {
    firstVisits: [5, 10, 30],
    longWaitDays: [180, 365],
    weeklyStreak: [4, 8, 12],
    decidedAndWent: [5, 10, 30],
    regular: [3, 5, 10],
  },
};

let seq = 0;
function visit(
  restaurantId: string,
  visitedAt: string,
  extra: Partial<AnnualReviewVisit> = {},
): AnnualReviewVisit {
  seq += 1;
  return {
    visitId: `v${seq}`,
    restaurantId,
    restaurantName: `店${restaurantId}`,
    restaurantCreatedAt: local(2026, 1, 1),
    visitedAt,
    ...extra,
  };
}

function session(
  mode: WrappedDecisionSession["mode"],
  createdAt: string,
  completedAt: string,
): WrappedDecisionSession {
  seq += 1;
  return { id: `s${seq}`, mode, createdAt, completedAt };
}

function wrappedSource(
  review: Partial<AnnualReviewSource>,
  decisionSessions: WrappedDecisionSession[] = [],
): WrappedSource {
  const visits = review.visits ?? [];
  // 指定がなければ「年内の最初の訪問がその店の初訪問」とみなす。
  const firstVisitAtByRestaurant: Record<string, string> = {};
  for (const v of [...visits].sort((a, b) => a.visitedAt.localeCompare(b.visitedAt))) {
    firstVisitAtByRestaurant[v.restaurantId] ??= v.visitedAt;
  }
  return {
    review: {
      year: 2026,
      visits,
      firstVisitAtByRestaurant,
      newSavedCount: 0,
      topGenres: [],
      topAreas: [],
      ...review,
    },
    decisionSessions,
  };
}

describe("buildWrappedSnapshot", () => {
  it("returns an empty snapshot without inventing anything", () => {
    const snapshot = buildWrappedSnapshot(wrappedSource({ newSavedCount: 3 }), OPTIONS);
    expect(snapshot).toMatchObject({
      year: 2026,
      timeZone: "Asia/Tokyo",
      asOfDate: null,
      dataLevel: "empty",
      activeDays: 0,
      dailyVisits: [],
      monthlyVisits: new Array(12).fill(0),
      weeklyStreak: null,
      decisions: { decidedCount: 0, byMode: [], decidingTime: null, wentFromDecisionCount: 0 },
      achievements: [],
    });
    expect(snapshot.review.newSavedCount).toBe(3);
  });

  it("marks a year with few visits as light", () => {
    const snapshot = buildWrappedSnapshot(
      wrappedSource({ visits: [visit("a", local(2026, 3, 1)), visit("b", local(2026, 3, 2))] }),
      OPTIONS,
    );
    expect(snapshot.dataLevel).toBe("light");
  });

  it("marks a year with enough visits as full", () => {
    const visits = [1, 2, 3, 4, 5].map((day) => visit(`r${day}`, local(2026, 4, day)));
    expect(buildWrappedSnapshot(wrappedSource({ visits }), OPTIONS).dataLevel).toBe("full");
  });

  it("counts active days by local date and keeps the calendar sorted", () => {
    const snapshot = buildWrappedSnapshot(
      wrappedSource({
        visits: [
          visit("a", local(2026, 5, 2, 20)),
          // 同じローカル日付の 2 回目(深夜 0 時前)は同じ日に数える。
          visit("b", local(2026, 5, 2, 23, 59)),
          visit("a", local(2026, 1, 3, 0, 1)),
        ],
      }),
      OPTIONS,
    );
    expect(snapshot.activeDays).toBe(2);
    expect(snapshot.dailyVisits).toEqual([
      { date: "2026-01-03", count: 1 },
      { date: "2026-05-02", count: 2 },
    ]);
    expect(snapshot.monthlyVisits[0]).toBe(1);
    expect(snapshot.monthlyVisits[4]).toBe(2);
  });

  it("finds the longest run of consecutive weeks (Monday start)", () => {
    // 2026-01-05 は月曜日。1/5, 1/11(同じ週の日曜), 1/12, 1/19 で 3 週連続。2/2 は 1 週あけて別の連続。
    const snapshot = buildWrappedSnapshot(
      wrappedSource({
        visits: [
          visit("a", local(2026, 1, 5)),
          visit("a", local(2026, 1, 11)),
          visit("b", local(2026, 1, 12)),
          visit("c", local(2026, 1, 19)),
          visit("d", local(2026, 2, 2)),
        ],
      }),
      OPTIONS,
    );
    expect(snapshot.weeklyStreak).toEqual({
      weeks: 3,
      startWeek: "2026-01-05",
      endWeek: "2026-01-19",
    });
  });

  it("does not show a streak below the minimum", () => {
    const snapshot = buildWrappedSnapshot(
      wrappedSource({ visits: [visit("a", local(2026, 1, 5)), visit("b", local(2026, 3, 2))] }),
      OPTIONS,
    );
    expect(snapshot.weeklyStreak).toBeNull();
  });

  it("sums deciding time only for plausible sessions and counts modes", () => {
    const snapshot = buildWrappedSnapshot(
      wrappedSource(
        {
          visits: [
            visit("a", local(2026, 2, 1), { decisionSessionId: "x" }),
            visit("b", local(2026, 2, 2)),
          ],
        },
        [
          session("gacha", local(2026, 2, 1, 12, 0), local(2026, 2, 1, 12, 3)),
          session("swipe", local(2026, 2, 2, 12, 0), local(2026, 2, 2, 12, 10)),
          session("gacha", local(2026, 2, 3, 12, 0), local(2026, 2, 3, 12, 2)),
          // 放置(上限超え)と時計のずれ(負)は合計に入れないが、決めた回数には数える。
          session("vote", local(2026, 2, 4, 9, 0), local(2026, 2, 4, 18, 0)),
          session("roulette", local(2026, 2, 5, 12, 0), local(2026, 2, 5, 11, 59)),
        ],
      ),
      OPTIONS,
    );
    expect(snapshot.decisions).toEqual({
      decidedCount: 5,
      byMode: [
        { mode: "gacha", count: 2 },
        { mode: "roulette", count: 1 },
        { mode: "swipe", count: 1 },
        { mode: "vote", count: 1 },
      ],
      decidingTime: { totalMs: 15 * 60 * 1000, measuredCount: 3 },
      wentFromDecisionCount: 1,
    });
  });

  it("gives no deciding time when nothing could be measured", () => {
    const snapshot = buildWrappedSnapshot(
      wrappedSource({}, [session("vote", local(2026, 2, 4, 9), local(2026, 2, 4, 18))]),
      OPTIONS,
    );
    expect(snapshot.decisions.decidedCount).toBe(1);
    expect(snapshot.decisions.decidingTime).toBeNull();
  });

  it("shows the as-of date only for the current year", () => {
    const now = new Date(2026, 11, 23, 10);
    const snapshot = buildWrappedSnapshot(wrappedSource({}), { ...OPTIONS, now });
    expect(snapshot.asOfDate).toBe("2026-12-23");
    expect(snapshot.generatedAt).toBe(now.toISOString());
  });

  describe("achievements", () => {
    it("awards only achievements the data actually reaches, at the highest tier", () => {
      const visits = [
        // 10 店に初めて行った(firstVisits の 10 段階)。
        ...Array.from({ length: 10 }, (_, i) =>
          visit(`n${i}`, local(2026, 3, i + 1), { decisionSessionId: i < 5 ? `d${i}` : undefined }),
        ),
        // 2025-01-01 に保存して 2026-06-01 に初訪問 → 516 日待った(longWait の 365 段階)。
        visit("old", local(2026, 6, 1), { restaurantCreatedAt: local(2025, 1, 1) }),
        // 同じ店に 3 回(regular の 3 段階)。
        visit("n0", local(2026, 7, 1)),
        visit("n0", local(2026, 8, 1)),
      ];
      const snapshot = buildWrappedSnapshot(wrappedSource({ visits }), OPTIONS);
      expect(snapshot.achievements).toEqual([
        { id: "firstVisits", tier: 10, value: 11 },
        {
          id: "longWait",
          tier: 365,
          value: 516,
          restaurant: { restaurantId: "old", restaurantName: "店old" },
        },
        { id: "decidedAndWent", tier: 5, value: 5 },
        {
          id: "regular",
          tier: 3,
          value: 3,
          restaurant: { restaurantId: "n0", restaurantName: "店n0" },
        },
      ]);
    });

    it("awards nothing when no tier is reached", () => {
      const snapshot = buildWrappedSnapshot(
        wrappedSource({ visits: [visit("a", local(2026, 3, 1)), visit("a", local(2026, 3, 2))] }),
        OPTIONS,
      );
      expect(snapshot.achievements).toEqual([]);
    });

    it("awards a weekly streak once it reaches a tier", () => {
      const visits = [5, 12, 19, 26].map((day) => visit("a", local(2026, 1, day)));
      const snapshot = buildWrappedSnapshot(wrappedSource({ visits }), OPTIONS);
      expect(snapshot.achievements).toContainEqual({ id: "weeklyStreak", tier: 4, value: 4 });
    });
  });

  it("produces a plain serializable object", () => {
    const visits = [visit("a", local(2026, 3, 1), { photoUri: "file:///a.jpg" })];
    const snapshot = buildWrappedSnapshot(
      wrappedSource({ visits }, [session("gacha", local(2026, 3, 1), local(2026, 3, 1, 12, 1))]),
      OPTIONS,
    );
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });
});

describe("localDateKey", () => {
  it("formats the local calendar date", () => {
    expect(localDateKey(new Date(2026, 0, 3, 0, 5))).toBe("2026-01-03");
    expect(localDateKey(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });
});
