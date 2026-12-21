import {
  buildAnnualReview,
  defaultReviewYear,
  reviewYearsSince,
  type AnnualReviewSource,
  type AnnualReviewVisit,
} from "./annualReview";

const OPTIONS = { dormantDays: 90, dormantLimit: 3, photoLimit: 9 };

/** ローカル時刻の日付を UTC ISO へ。年・月の境界をローカルで扱う前提に合わせる。 */
function local(year: number, month: number, day: number): string {
  return new Date(year, month - 1, day, 12).toISOString();
}

function visit(
  id: string,
  restaurantId: string,
  visitedAt: string,
  extra: Partial<AnnualReviewVisit> = {},
): AnnualReviewVisit {
  return {
    visitId: id,
    restaurantId,
    restaurantName: `店${restaurantId}`,
    restaurantCreatedAt: local(2026, 1, 1),
    visitedAt,
    ...extra,
  };
}

function source(partial: Partial<AnnualReviewSource>): AnnualReviewSource {
  return {
    year: 2026,
    visits: [],
    firstVisitAtByRestaurant: {},
    newSavedCount: 0,
    topGenres: [],
    topAreas: [],
    ...partial,
  };
}

describe("buildAnnualReview", () => {
  it("returns an empty review for a year without visits", () => {
    const review = buildAnnualReview(source({ newSavedCount: 4 }), OPTIONS);
    expect(review).toMatchObject({
      visitCount: 0,
      visitedRestaurantCount: 0,
      newSavedCount: 4,
      firstTimeCount: 0,
      dormantVisited: { count: 0, items: [] },
      mostVisited: null,
      busiestMonth: null,
      photos: [],
    });
  });

  it("counts visits, distinct restaurants and the busiest month", () => {
    const review = buildAnnualReview(
      source({
        visits: [
          visit("v1", "a", local(2026, 3, 1)),
          visit("v2", "a", local(2026, 3, 20)),
          visit("v3", "b", local(2026, 7, 5)),
        ],
        firstVisitAtByRestaurant: { a: local(2026, 3, 1), b: local(2026, 7, 5) },
      }),
      OPTIONS,
    );
    expect(review.visitCount).toBe(3);
    expect(review.visitedRestaurantCount).toBe(2);
    expect(review.busiestMonth).toEqual({ month: 3, count: 2 });
  });

  it("counts only restaurants first visited this year as first-time", () => {
    const review = buildAnnualReview(
      source({
        visits: [visit("v1", "old", local(2026, 2, 1)), visit("v2", "new", local(2026, 2, 2))],
        firstVisitAtByRestaurant: { old: local(2025, 5, 1), new: local(2026, 2, 2) },
      }),
      OPTIONS,
    );
    expect(review.firstTimeCount).toBe(1);
  });

  it("lists dormant restaurants by how long they waited", () => {
    const review = buildAnnualReview(
      source({
        visits: [
          visit("v1", "short", local(2026, 6, 1), { restaurantCreatedAt: local(2026, 5, 1) }),
          visit("v2", "long", local(2026, 6, 1), { restaurantCreatedAt: local(2024, 6, 1) }),
          visit("v3", "mid", local(2026, 6, 1), { restaurantCreatedAt: local(2025, 6, 1) }),
        ],
        firstVisitAtByRestaurant: {
          short: local(2026, 6, 1),
          long: local(2026, 6, 1),
          mid: local(2026, 6, 1),
        },
      }),
      OPTIONS,
    );
    expect(review.dormantVisited.count).toBe(2);
    expect(review.dormantVisited.items.map((item) => item.restaurantId)).toEqual(["long", "mid"]);
  });

  it("picks the most visited restaurant only when visited twice or more", () => {
    const once = buildAnnualReview(
      source({
        visits: [visit("v1", "a", local(2026, 1, 5))],
        firstVisitAtByRestaurant: { a: local(2026, 1, 5) },
      }),
      OPTIONS,
    );
    expect(once.mostVisited).toBeNull();

    const tied = buildAnnualReview(
      source({
        visits: [
          visit("v1", "a", local(2026, 1, 5)),
          visit("v2", "a", local(2026, 2, 5)),
          visit("v3", "b", local(2026, 3, 5)),
          visit("v4", "b", local(2026, 9, 5)),
        ],
        firstVisitAtByRestaurant: { a: local(2026, 1, 5), b: local(2026, 3, 5) },
      }),
      OPTIONS,
    );
    // 同数なら最近行った方。
    expect(tied.mostVisited).toEqual({ restaurantId: "b", restaurantName: "店b", count: 2 });
  });

  it("keeps the newest photos up to the limit", () => {
    const visits = Array.from({ length: 12 }, (_, index) =>
      visit(`v${index}`, "a", local(2026, 1 + (index % 12), 10), { photoUri: `p${index}` }),
    );
    visits.push(visit("nophoto", "a", local(2026, 12, 31)));
    const review = buildAnnualReview(
      source({ visits, firstVisitAtByRestaurant: { a: local(2026, 1, 10) } }),
      OPTIONS,
    );
    expect(review.photos).toHaveLength(9);
    expect(review.photos[0].photoUri).toBe("p11");
  });
});

describe("defaultReviewYear", () => {
  it("uses this year normally", () => {
    expect(defaultReviewYear([2026, 2025], new Date(2026, 11, 22))).toBe(2026);
  });

  it("uses last year during January when it has data", () => {
    expect(defaultReviewYear([2027, 2026], new Date(2027, 0, 10))).toBe(2026);
    expect(defaultReviewYear([2027], new Date(2027, 0, 10))).toBe(2027);
  });
});

describe("reviewYearsSince", () => {
  it("lists years from the earliest record to this year, newest first", () => {
    expect(reviewYearsSince(local(2024, 8, 1), new Date(2026, 5, 1))).toEqual([2026, 2025, 2024]);
  });

  it("returns only this year when there is no data", () => {
    expect(reviewYearsSince(null, new Date(2026, 5, 1))).toEqual([2026]);
  });
});
