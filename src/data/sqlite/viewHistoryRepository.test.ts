import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteViewHistoryRepository, VIEW_HISTORY_LIMIT } from "./viewHistoryRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * 閲覧履歴: 同一店舗の集約・上限100件の自動削除・手動削除(個別/全件)を検証する。
 * viewed_atの順序判定が同一ミリ秒でタイにならないよう、フェイクタイマーで時刻を進める。
 */

async function makeRepos() {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  const owner = async () => TEST_OWNER_ID;
  return {
    restaurants: new SqliteRestaurantRepository(db, owner),
    history: new SqliteViewHistoryRepository(db, owner),
  };
}

describe("SqliteViewHistoryRepository", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2026-07-05T10:00:00.000Z") });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const tick = () => jest.advanceTimersByTime(1000);

  it("records views newest-first and aggregates repeat views of the same restaurant", async () => {
    const { restaurants, history } = await makeRepos();
    const first = await restaurants.create({ name: "一軒目", sourceType: "manual" });
    const second = await restaurants.create({ name: "二軒目", sourceType: "manual" });

    await history.record(first.id);
    tick();
    await history.record(second.id);
    tick();
    // 同じ店の再閲覧は行を増やさず先頭に上がる。
    await history.record(first.id);

    const entries = await history.listRecent();
    expect(entries).toHaveLength(2);
    expect(entries[0].restaurant.id).toBe(first.id);
    expect(entries[1].restaurant.id).toBe(second.id);
  });

  it("keeps at most the limit, dropping the oldest entries", async () => {
    const { restaurants, history } = await makeRepos();
    const ids: string[] = [];
    for (let i = 0; i < VIEW_HISTORY_LIMIT + 2; i += 1) {
      const created = await restaurants.create({ name: `店${i}`, sourceType: "manual" });
      ids.push(created.id);
      await history.record(created.id);
      tick();
    }

    const entries = await history.listRecent();
    expect(entries).toHaveLength(VIEW_HISTORY_LIMIT);
    // 最初に閲覧した2件が落ちている。
    const remaining = new Set(entries.map((entry) => entry.restaurant.id));
    expect(remaining.has(ids[0])).toBe(false);
    expect(remaining.has(ids[1])).toBe(false);
    expect(remaining.has(ids[ids.length - 1])).toBe(true);
  });

  it("removes a single entry and clears all entries", async () => {
    const { restaurants, history } = await makeRepos();
    const first = await restaurants.create({ name: "残す店", sourceType: "manual" });
    const second = await restaurants.create({ name: "消す店", sourceType: "manual" });
    await history.record(first.id);
    tick();
    await history.record(second.id);

    const entries = await history.listRecent();
    const target = entries.find((entry) => entry.restaurant.id === second.id)!;
    await history.remove(target.id);
    expect((await history.listRecent()).map((entry) => entry.restaurant.id)).toEqual([first.id]);

    await history.clear();
    expect(await history.listRecent()).toEqual([]);
  });

  it("drops history rows when the restaurant is deleted (FK cascade)", async () => {
    const { restaurants, history } = await makeRepos();
    const created = await restaurants.create({ name: "削除店", sourceType: "manual" });
    await history.record(created.id);

    await restaurants.delete(created.id);
    expect(await history.listRecent()).toEqual([]);
  });
});
