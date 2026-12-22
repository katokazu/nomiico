import type { Restaurant } from "./models";
import {
  buildNotificationSlots,
  buildReminderContent,
  deliveredReminders,
  normalizeNotifyTimes,
  parseNotifyTime,
  planResurfacing,
  selectResurfacingCandidates,
  type ResurfacingSettings,
} from "./resurfacingPlan";

/** docs/specs/resurfacing.md の候補選定・スケジュール枠を検証する。 */

// 通知時刻はローカル時刻で扱うため、TZに依存しないようローカル指定で作る。
const NOW = new Date(2026, 11, 21, 10, 0, 0); // 2026-12-21 10:00 (local)
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY_MS).toISOString();
}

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
    createdAt: daysAgo(120),
    updatedAt: daysAgo(120),
    ...overrides,
  };
}

const SETTINGS: ResurfacingSettings = {
  notificationsEnabled: true,
  notifyTimes: ["11:00", "17:00"],
  notifyMaxPerDay: 1,
  resurfaceAfterDays: 90,
};

describe("parseNotifyTime / normalizeNotifyTimes", () => {
  it("parses HH:MM and rejects invalid values", () => {
    expect(parseNotifyTime("09:30")).toEqual({ hour: 9, minute: 30 });
    expect(parseNotifyTime("24:00")).toBeNull();
    expect(parseNotifyTime("abc")).toBeNull();
  });

  it("sorts, dedupes and falls back to defaults when empty", () => {
    expect(normalizeNotifyTimes(["17:00", "9:05", "17:00", "bad"])).toEqual(["09:05", "17:00"]);
    expect(normalizeNotifyTimes(undefined)).toEqual(["11:00", "17:00"]);
    expect(normalizeNotifyTimes([])).toEqual(["11:00", "17:00"]);
  });
});

describe("buildNotificationSlots", () => {
  it("takes up to maxPerDay future slots per day", () => {
    const slots = buildNotificationSlots(NOW, ["11:00", "17:00"], 1, 3, 10);

    expect(slots.map((slot) => [slot.getDate(), slot.getHours()])).toEqual([
      [21, 11],
      [22, 11],
      [23, 11],
    ]);
  });

  it("uses a later slot today when the earlier one has passed", () => {
    const afternoon = new Date(2026, 11, 21, 12, 0, 0);
    const slots = buildNotificationSlots(afternoon, ["11:00", "17:00"], 1, 2, 10);

    expect(slots.map((slot) => [slot.getDate(), slot.getHours()])).toEqual([
      [21, 17],
      [22, 11],
    ]);
  });

  it("caps the number of pending slots", () => {
    expect(buildNotificationSlots(NOW, ["11:00", "17:00"], 2, 7, 5)).toHaveLength(5);
  });

  it("returns nothing when the daily limit is zero", () => {
    expect(buildNotificationSlots(NOW, ["11:00"], 0)).toEqual([]);
  });
});

describe("selectResurfacingCandidates", () => {
  it("keeps only unvisited, unarchived candidates past the dormant threshold", () => {
    const restaurants = [
      makeRestaurant({ id: "ok" }),
      makeRestaurant({ id: "young", createdAt: daysAgo(10) }),
      makeRestaurant({ id: "visited", visited: true, visitCount: 1 }),
      makeRestaurant({ id: "archived", archived: true }),
    ];

    const picked = selectResurfacingCandidates(restaurants, 90, NOW, 10);

    expect(picked.map((r) => r.id)).toEqual(["ok"]);
  });

  it("skips candidates suggested recently and allows them again later", () => {
    const restaurants = [
      makeRestaurant({ id: "recent", lastSuggestedAt: daysAgo(3) }),
      makeRestaurant({ id: "old-suggest", lastSuggestedAt: daysAgo(45) }),
    ];

    const picked = selectResurfacingCandidates(restaurants, 90, NOW, 10);

    expect(picked.map((r) => r.id)).toEqual(["old-suggest"]);
  });

  it("orders by score (desire, age, unseen) and respects the limit", () => {
    const restaurants = [
      makeRestaurant({ id: "low", desireLevel: 1 }),
      makeRestaurant({ id: "high", desireLevel: 5 }),
      makeRestaurant({ id: "high-old", desireLevel: 5, createdAt: daysAgo(170) }),
    ];

    const picked = selectResurfacingCandidates(restaurants, 90, NOW, 2);

    expect(picked.map((r) => r.id)).toEqual(["high-old", "high"]);
  });
});

describe("buildReminderContent", () => {
  it("uses the dormant message under the still-want threshold", () => {
    const content = buildReminderContent(makeRestaurant({ id: "a", name: "焼鳥屋" }), NOW);

    expect(content.kind).toBe("dormant");
    expect(content.body).toBe("120日前に保存した「焼鳥屋」、そろそろ行ってみない？");
  });

  it("asks 'still want?' for long-unvisited candidates", () => {
    const content = buildReminderContent(
      makeRestaurant({ id: "a", name: "焼鳥屋", createdAt: daysAgo(200) }),
      NOW,
    );

    expect(content.kind).toBe("stillWant");
    expect(content.body).toBe("200日前に保存した「焼鳥屋」、まだ行きたい？");
  });
});

describe("planResurfacing", () => {
  it("returns nothing when notifications are off", () => {
    const plan = planResurfacing([makeRestaurant({ id: "a" })], {
      ...SETTINGS,
      notificationsEnabled: false,
    }, NOW);

    expect(plan).toEqual([]);
  });

  it("returns nothing when there are no eligible candidates", () => {
    expect(planResurfacing([makeRestaurant({ id: "a", visited: true })], SETTINGS, NOW)).toEqual(
      [],
    );
  });

  it("assigns one distinct restaurant per slot in score order", () => {
    const restaurants = [
      makeRestaurant({ id: "a", desireLevel: 5 }),
      makeRestaurant({ id: "b", desireLevel: 2 }),
    ];

    const plan = planResurfacing(restaurants, SETTINGS, NOW);

    expect(plan.map((reminder) => reminder.restaurantId)).toEqual(["a", "b"]);
    expect(new Date(plan[0].fireAt).getTime()).toBe(new Date(2026, 11, 21, 11).getTime());
    expect(new Date(plan[1].fireAt).getTime()).toBe(new Date(2026, 11, 22, 11).getTime());
  });
});

describe("deliveredReminders", () => {
  it("returns reminders whose fire time has passed", () => {
    const plan = [
      { fireAt: daysAgo(1), id: "past" },
      { fireAt: new Date(NOW.getTime() + 1000).toISOString(), id: "future" },
    ];

    expect(deliveredReminders(plan, NOW).map((entry) => entry.id)).toEqual(["past"]);
  });
});
