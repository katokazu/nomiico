import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import { nextNotifyTime, planBackupReminder } from "@/domain/backupReminder";

import {
  loadBackupReminder,
  scheduleBackupReminder,
  setBackupReminderEnabled,
  snoozeBackupReminder,
} from "./backupReminder";

jest.mock("expo-secure-store", () => ({}));

const at = (day: number, hour = 9) => new Date(2026, 0, day, hour);
const base = {
  setting: { enabled: true },
  exports: [],
  firstCreatedAt: at(1).toISOString(),
  createdSince: 1,
  days: 30,
  newRestaurants: 20,
};

describe("バックアップの案内の判定 (SAFE04)", () => {
  it("既定ではオフで、店が無ければ案内しない", () => {
    expect(planBackupReminder({ ...base, setting: undefined, now: at(60) })).toBeNull();
    expect(planBackupReminder({ ...base, firstCreatedAt: undefined, now: at(60) })).toBeNull();
  });

  it("最初の登録か前回の書き出しから30日、または20店増えたら案内する", () => {
    expect(planBackupReminder({ ...base, now: at(2) })?.dueAt).toEqual(at(31));
    const exported = { ...base, exports: [{ generatedAt: at(10).toISOString() }, undefined] };
    expect(planBackupReminder({ ...exported, now: at(11) })?.dueAt).toEqual(at(40));
    expect(planBackupReminder({ ...exported, createdSince: 20, now: at(11) })?.dueAt).toEqual(
      at(11),
    );
  });

  it("「後で」の間は待ち、次の通知の時間帯に合わせる", () => {
    const setting = { enabled: true, snoozedUntil: at(45).toISOString() };
    expect(planBackupReminder({ ...base, setting, now: at(40) })?.dueAt).toEqual(at(45));
    expect(nextNotifyTime(at(45, 12), ["11:00", "17:00"])).toEqual(at(45, 17));
    expect(nextNotifyTime(at(45, 18), ["11:00", "17:00"])).toEqual(at(46, 11));
  });
});

describe("バックアップの案内の予約 (SAFE04)", () => {
  async function setup() {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
    await repo.restaurants.create({ name: "店", sourceType: "manual" });
    const fired: Date[] = [];
    const notifier = {
      getPermission: async () => "granted" as const,
      scheduleBackup: async (fireAt: Date) => void fired.push(fireAt),
    };
    return { repo, notifier, fired };
  }

  it("届いたまま放置しても毎日は出さず、7日空ける。停止すると予約しない", async () => {
    const { repo, notifier, fired } = await setup();
    expect(await scheduleBackupReminder(repo, notifier)).toBeNull();
    await setBackupReminderEnabled(repo, true);
    const first = await scheduleBackupReminder(repo, notifier);
    expect(first).not.toBeNull();
    const nextDay = new Date(first!.getTime() + 60 * 60 * 1000);
    const second = await scheduleBackupReminder(repo, notifier, nextDay);
    expect(second!.getTime() - first!.getTime()).toBeGreaterThanOrEqual(7 * 24 * 60 * 60 * 1000);

    await setBackupReminderEnabled(repo, false);
    expect(await scheduleBackupReminder(repo, notifier, nextDay)).toBeNull();
    expect(fired).toHaveLength(2);
  });

  it("通知が許可されていなくても、画面の案内の判定はできる", async () => {
    const { repo, notifier } = await setup();
    await setBackupReminderEnabled(repo, true);
    const denied = { ...notifier, getPermission: async () => "denied" as const };
    expect(await scheduleBackupReminder(repo, denied)).toBeNull();
    const later = new Date();
    later.setDate(later.getDate() + 31);
    expect((await loadBackupReminder(repo, later))!.dueAt <= later).toBe(true);
    await snoozeBackupReminder(repo, later);
    expect((await loadBackupReminder(repo, later))!.dueAt > later).toBe(true);
  });
});
