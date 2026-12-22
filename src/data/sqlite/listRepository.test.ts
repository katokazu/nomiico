import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteListRepository } from "./listRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * リスト(docs/specs/lists.md)。アクティブなリストが候補抽出・一覧・検索の全部に効き、
 * 書き出し用の全件取得には効かないことを固定する(ADR 0011 #結果: 漏れると文脈が一部だけ効かない)。
 */
async function setup() {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  const owner = async () => TEST_OWNER_ID;
  const lists = new SqliteListRepository(db, owner);
  const restaurants = new SqliteRestaurantRepository(db, owner, () => lists.getActiveListId());
  const decisions = new SqliteDecisionRepository(db, restaurants, owner);
  const kyoto = await restaurants.create({ name: "京都の店", sourceType: "manual" });
  const office = await restaurants.create({ name: "会社近くの店", sourceType: "manual" });
  const both = await restaurants.create({ name: "どちらにも", sourceType: "manual" });
  const trip = await lists.createList("京都旅行");
  const work = await lists.createList("会社近く");
  await lists.setRestaurantLists(kyoto.id, [trip.id]);
  await lists.setRestaurantLists(office.id, [work.id]);
  await lists.setRestaurantLists(both.id, [trip.id, work.id]);
  return { db, lists, restaurants, decisions, kyoto, office, both, trip, work };
}

const names = (rows: { name: string }[]) => rows.map((row) => row.name).sort();

describe("SqliteListRepository", () => {
  it("returns every restaurant while 'all' is active", async () => {
    const { lists, restaurants } = await setup();
    expect(await lists.getActiveListId()).toBeNull();
    expect(await restaurants.countCandidates({})).toBe(3);
    expect(await restaurants.list({ includeVisited: true })).toHaveLength(3);
  });

  it("limits candidates, list and search to the active list", async () => {
    const { lists, restaurants, trip } = await setup();
    await lists.setActiveListId(trip.id);

    expect(names(await restaurants.pickCandidates({}))).toEqual(["どちらにも", "京都の店"]);
    expect(await restaurants.countCandidates({})).toBe(2);
    expect(names(await restaurants.list({ includeVisited: true }))).toEqual([
      "どちらにも",
      "京都の店",
    ]);
    expect(names(await restaurants.search({ nameQuery: "店" }))).toEqual(["京都の店"]);
  });

  it("keeps export (ignoreActiveList) on every restaurant", async () => {
    const { lists, restaurants, trip } = await setup();
    await lists.setActiveListId(trip.id);
    expect(
      await restaurants.list({
        includeVisited: true,
        includeArchived: true,
        ignoreActiveList: true,
      }),
    ).toHaveLength(3);
  });

  it("snapshots decision candidates from the active list", async () => {
    const { lists, decisions, work } = await setup();
    await lists.setActiveListId(work.id);
    const session = await decisions.startSession("swipe", {});
    await lists.setActiveListId(null);
    // 途中で切り替えても、作成時の候補スナップショットのまま続く(docs/specs/lists.md #エッジケース)。
    const reread = await decisions.getSession(session.id);
    expect(reread.candidates?.map((c) => c.restaurantId).sort()).toEqual(
      session.candidates?.map((c) => c.restaurantId).sort(),
    );
    expect(session.candidates).toHaveLength(2);
  });

  it("attaches lists to restaurants", async () => {
    const { restaurants, both } = await setup();
    const found = await restaurants.findById(both.id);
    expect(found?.lists.map((list) => list.name).sort()).toEqual(["京都旅行", "会社近く"]);
  });

  it("falls back to 'all' when the active list is deleted, keeping the restaurants", async () => {
    const { lists, restaurants, trip } = await setup();
    await lists.setActiveListId(trip.id);
    await lists.deleteList(trip.id);

    expect(await lists.getActiveListId()).toBeNull();
    expect(await restaurants.countCandidates({})).toBe(3);
  });

  it("persists the active list across repository instances (app restart)", async () => {
    const { db, lists, trip } = await setup();
    await lists.setActiveListId(trip.id);
    const reopened = new SqliteListRepository(db, async () => TEST_OWNER_ID);
    expect((await reopened.getActiveList())?.name).toBe("京都旅行");
  });

  it("counts members excluding archived restaurants", async () => {
    const { lists, restaurants, kyoto } = await setup();
    await restaurants.setArchived(kyoto.id, true);
    const counts = await lists.listListsWithCounts();
    expect(counts.map((list) => [list.name, list.restaurantCount])).toEqual([
      ["京都旅行", 1],
      ["会社近く", 2],
    ]);
  });

  it("adds restaurants to a list without duplicating memberships", async () => {
    const { lists, restaurants, office, trip } = await setup();
    await lists.addRestaurantsToList(trip.id, [office.id, office.id]);
    await lists.addRestaurantsToList(trip.id, [office.id]);
    await lists.setActiveListId(trip.id);
    expect(await restaurants.countCandidates({})).toBe(3);
  });

  it("rejects duplicated and empty list names", async () => {
    const { lists } = await setup();
    await expectConstraintError(lists.createList("京都旅行"));
    await expect(lists.createList("  ")).rejects.toThrow("list name is empty");
  });
});
