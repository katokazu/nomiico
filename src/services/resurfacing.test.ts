import { eq } from "drizzle-orm";

import type { db as Database } from "@/data/sqlite/client";
import { SqliteRestaurantRepository } from "@/data/sqlite/restaurantRepository";
import { restaurants } from "@/data/sqlite/schema";
import { SqliteSettingsRepository } from "@/data/sqlite/settingsRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import type { PlannedReminder } from "@/domain/resurfacingPlan";

import {
  ACTION_ARCHIVE,
  handleReminderResponse,
  scheduleReminders,
  type NotificationPermissionState,
  type Notifier,
} from "./resurfacing";

/** docs/specs/resurfacing.md のスケジュール入れ替えと通知応答を、実SQLite+偽Notifierで検証する。 */

const NOW = new Date(2026, 11, 21, 10, 0, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

class FakeNotifier implements Notifier {
  scheduled: PlannedReminder[] = [];
  cancelCount = 0;
  private nextId = 1;
  constructor(public permission: NotificationPermissionState = "granted") {}
  async getPermission() {
    return this.permission;
  }
  async requestPermission() {
    return this.permission;
  }
  async cancelAllScheduled() {
    this.cancelCount += 1;
    this.scheduled = [];
  }
  async schedule(reminder: PlannedReminder) {
    this.scheduled.push(reminder);
    return `n${this.nextId++}`;
  }
}

async function setup() {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  const owner = async () => TEST_OWNER_ID;
  const restaurantRepo = new SqliteRestaurantRepository(db, owner);
  const settingsRepo = new SqliteSettingsRepository(db, owner);

  async function addRestaurant(name: string, ageDays: number) {
    const created = await restaurantRepo.create({ name, sourceType: "manual" });
    await db
      .update(restaurants)
      .set({ createdAt: new Date(NOW.getTime() - ageDays * DAY_MS).toISOString() })
      .where(eq(restaurants.id, created.id));
    return created.id;
  }

  return { restaurantRepo, settingsRepo, addRestaurant };
}

describe("scheduleReminders", () => {
  it("schedules dormant candidates and stores the plan", async () => {
    const { restaurantRepo, settingsRepo, addRestaurant } = await setup();
    const oldId = await addRestaurant("寝かせ店", 120);
    await addRestaurant("最近の店", 5);
    const notifier = new FakeNotifier();

    const plan = await scheduleReminders({
      restaurants: restaurantRepo,
      settings: settingsRepo,
      notifier,
      now: () => NOW,
    });

    expect(plan.map((reminder) => reminder.restaurantId)).toEqual([oldId]);
    expect(notifier.scheduled).toHaveLength(1);
    expect(await settingsRepo.getResurfacingPlan()).toEqual(plan);
  });

  it("schedules nothing when notifications are off or not permitted", async () => {
    const { restaurantRepo, settingsRepo, addRestaurant } = await setup();
    await addRestaurant("寝かせ店", 120);

    const denied = new FakeNotifier("denied");
    await scheduleReminders({
      restaurants: restaurantRepo,
      settings: settingsRepo,
      notifier: denied,
      now: () => NOW,
    });
    expect(denied.scheduled).toEqual([]);

    await settingsRepo.updateSettings({ notificationsEnabled: false });
    const granted = new FakeNotifier("granted");
    await scheduleReminders({
      restaurants: restaurantRepo,
      settings: settingsRepo,
      notifier: granted,
      now: () => NOW,
    });
    expect(granted.scheduled).toEqual([]);
    expect(granted.cancelCount).toBe(1);
    expect(await settingsRepo.getResurfacingPlan()).toEqual([]);
  });

  it("marks delivered reminders as suggested and does not re-notify them", async () => {
    const { restaurantRepo, settingsRepo, addRestaurant } = await setup();
    const id = await addRestaurant("寝かせ店", 120);
    const firstNotifier = new FakeNotifier();
    const [first] = await scheduleReminders({
      restaurants: restaurantRepo,
      settings: settingsRepo,
      notifier: firstNotifier,
      now: () => NOW,
    });

    // 発火時刻を過ぎてから再起動した想定
    const later = new Date(new Date(first.fireAt).getTime() + 60 * 60 * 1000);
    const secondNotifier = new FakeNotifier();
    const replanned = await scheduleReminders({
      restaurants: restaurantRepo,
      settings: settingsRepo,
      notifier: secondNotifier,
      now: () => later,
    });

    expect((await restaurantRepo.findById(id))?.lastSuggestedAt).toBe(first.fireAt);
    expect(replanned).toEqual([]);
  });
});

describe("handleReminderResponse", () => {
  it("opens the restaurant and records it as suggested on tap", async () => {
    const { restaurantRepo, addRestaurant } = await setup();
    const id = await addRestaurant("寝かせ店", 120);

    const result = await handleReminderResponse(
      restaurantRepo,
      { restaurantId: id, kind: "dormant" },
      "expo.modules.notifications.actions.DEFAULT",
      NOW,
    );

    expect(result).toEqual({ kind: "open", restaurantId: id });
    expect((await restaurantRepo.findById(id))?.lastSuggestedAt).toBe(NOW.toISOString());
  });

  it("archives on the archive action", async () => {
    const { restaurantRepo, addRestaurant } = await setup();
    const id = await addRestaurant("寝かせ店", 200);

    const result = await handleReminderResponse(
      restaurantRepo,
      { restaurantId: id, kind: "stillWant" },
      ACTION_ARCHIVE,
      NOW,
    );

    expect(result).toEqual({ kind: "archived", restaurantId: id });
    expect((await restaurantRepo.findById(id))?.archived).toBe(true);
  });

  it("ignores foreign or stale notification data", async () => {
    const { restaurantRepo } = await setup();

    expect(await handleReminderResponse(restaurantRepo, { foo: 1 }, "x", NOW)).toEqual({
      kind: "ignored",
    });
    expect(
      await handleReminderResponse(
        restaurantRepo,
        { restaurantId: "missing", kind: "dormant" },
        "x",
        NOW,
      ),
    ).toEqual({ kind: "ignored" });
  });
});
