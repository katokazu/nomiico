import { eq } from "drizzle-orm";

import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import * as schema from "@/data/sqlite/schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import type { Restaurant } from "@/domain/models";

import { ActiveDecisionError, mergeRestaurants } from "./mergeRestaurants";
import { RestaurantConflictError } from "./registration";

jest.mock("@/data/sqlite", () => ({}));

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
  const create = async (name: string, patch: Partial<Restaurant> = {}, url?: string) => {
    const saved = await repo.restaurants.create({ name, sourceUrl: url, sourceType: "manual" });
    return repo.restaurants.update(saved.id, patch);
  };
  const reload = async (id: string) => (await repo.restaurants.findById(id))!;
  return { db, repo, create, reload };
}

/** 全テーブルの中身。失敗時に何も変わっていないことを確かめる。 */
async function dump(db: ReturnType<typeof createTestDb>) {
  const tables = [
    schema.restaurants,
    schema.visits,
    schema.decisionSessions,
    schema.decisionCandidates,
    schema.viewHistory,
    schema.restaurantTags,
    schema.restaurantLists,
    schema.drafts,
  ];
  return JSON.stringify(await Promise.all(tables.map((table) => db.select().from(table))));
}

describe("店舗の統合 (A3)", () => {
  it("訪問の ID と写真、URL・ラベル・所属・メモを両方残し、古い保存日を使う", async () => {
    const { db, repo, create, reload } = await setup();
    const keep = await create("とり吉", { memo: "予約必須" }, "https://a.example/1");
    const drop = await create(
      "とり吉 本店",
      { memo: "個室あり", address: "京都市中京区", extraUrls: ["https://a.example/1"] },
      "https://b.example/2",
    );
    await db
      .update(schema.restaurants)
      .set({ createdAt: "2020-01-01T00:00:00.000Z", pinnedAt: "2026-01-01T00:00:00.000Z" })
      .where(eq(schema.restaurants.id, drop.id));
    const tag = await repo.tags.createTag("個室", "custom");
    const list = await repo.lists.createList("京都旅行");
    await repo.tags.setRestaurantTags(keep.id, [tag.id]);
    await repo.tags.setRestaurantTags(drop.id, [tag.id]);
    await repo.lists.setRestaurantLists(drop.id, [list.id]);
    await repo.visits.addVisit({ restaurantId: keep.id, visitedAt: "2025-01-01T03:00:00.000Z" });
    const visit = await repo.visits.addVisit({
      restaurantId: drop.id,
      visitedAt: "2025-05-01T03:00:00.000Z",
      photoUri: "file:///x/visit.jpg",
      memo: "おいしい",
    });
    await repo.viewHistory.record(keep.id);
    await repo.viewHistory.record(drop.id);

    const merged = await mergeRestaurants(repo, {
      keep: await reload(keep.id),
      drop: await reload(drop.id),
      choices: { name: "drop" },
      keepUnrecordedVisits: true,
    });

    expect(merged).toMatchObject({
      id: keep.id,
      name: "とり吉 本店",
      address: "京都市中京区",
      memo: "予約必須\n---\n個室あり",
      sourceUrl: "https://a.example/1",
      extraUrls: ["https://b.example/2"],
      createdAt: "2020-01-01T00:00:00.000Z",
      pinnedAt: "2026-01-01T00:00:00.000Z",
      visited: true,
      visitCount: 2,
      lastVisitedAt: "2025-05-01T03:00:00.000Z",
    });
    expect(merged.tags.map((item) => item.id)).toEqual([tag.id]);
    expect(merged.lists.map((item) => item.id)).toEqual([list.id]);
    expect(await repo.visits.findById(visit.id)).toMatchObject({
      restaurantId: keep.id,
      photoUri: "file:///x/visit.jpg",
      memo: "おいしい",
    });
    expect(await repo.restaurants.findById(drop.id)).toBeNull();
    expect(await repo.viewHistory.listRecent()).toHaveLength(1);
  });

  it("写真は両方の店の分を残し、選んだほうを表紙にする", async () => {
    const { repo, create } = await setup();
    const keep = await create("A", { thumbnailUrl: "file:///x/a.jpg" });
    const drop = await create("B", { thumbnailUrl: "file:///x/b.jpg" });
    const merged = await mergeRestaurants(repo, {
      keep,
      drop,
      choices: { thumbnailUrl: "drop" },
      keepUnrecordedVisits: true,
    });
    expect(merged.thumbnailUrl).toBe("file:///x/b.jpg");
    expect(merged.photos?.map((photo) => photo.uri)).toEqual(["file:///x/b.jpg", "file:///x/a.jpg"]);
    expect(await repo.drafts.list()).toEqual([]);
  });

  it("同じ投票に両店があれば票を足し、決定先を引き継ぐ", async () => {
    const { repo, create, reload } = await setup();
    const keep = await create("A");
    const drop = await create("B");
    await create("C");
    const session = await repo.decisions.startSession("vote", {}, { participantCount: 3 });
    await repo.decisions.castVote(session.id, keep.id);
    await repo.decisions.castVote(session.id, drop.id);
    await repo.decisions.castVote(session.id, drop.id);
    await repo.decisions.complete(session.id, drop.id);

    await mergeRestaurants(repo, {
      keep: await reload(keep.id),
      drop: await reload(drop.id),
      choices: {},
      keepUnrecordedVisits: true,
    });

    const after = await repo.decisions.getSession(session.id);
    expect(after.decidedRestaurantId).toBe(keep.id);
    expect(after.candidates).toHaveLength(2);
    expect(after.candidates.find((item) => item.restaurantId === keep.id)?.tally).toBe(3);
  });

  it("途中の抽選があれば止め、同意したときだけ中止して続ける", async () => {
    const { db, repo, create } = await setup();
    const keep = await create("A");
    const drop = await create("B");
    const session = await repo.decisions.startSession("gacha", {});
    const params = { keep, drop, choices: {}, keepUnrecordedVisits: true };
    const before = await dump(db);
    await expect(mergeRestaurants(repo, params)).rejects.toBeInstanceOf(ActiveDecisionError);
    expect(await dump(db)).toBe(before);

    await mergeRestaurants(repo, { ...params, cancelActive: true });
    expect((await repo.decisions.getSession(session.id)).status).toBe("cancelled");
  });

  it("確認後に変わった店はまとめない", async () => {
    const { db, repo, create } = await setup();
    const keep = await create("A");
    const drop = await create("B");
    await db
      .update(schema.restaurants)
      .set({ updatedAt: "2099-01-01T00:00:00.000Z" })
      .where(eq(schema.restaurants.id, drop.id));
    await expect(
      mergeRestaurants(repo, { keep, drop, choices: {}, keepUnrecordedVisits: true }),
    ).rejects.toBeInstanceOf(RestaurantConflictError);
  });

  it("途中で失敗したら、参照も写真の退避もすべて元に戻る", async () => {
    const { db, repo, create, reload } = await setup();
    const keep = await create("A", { thumbnailUrl: "file:///x/a.jpg" });
    const drop = await create("B", { thumbnailUrl: "file:///x/b.jpg" });
    await repo.visits.addVisit({ restaurantId: drop.id });
    const before = await dump(db);
    const update = jest.spyOn(repo.restaurants, "update").mockRejectedValue(new Error("disk full"));
    await expect(
      mergeRestaurants(repo, {
        keep,
        drop: await reload(drop.id),
        choices: {},
        keepUnrecordedVisits: true,
      }),
    ).rejects.toThrow("disk full");
    update.mockRestore();
    expect(await dump(db)).toBe(before);
  });

  it("付け替えられない訪問が残るなら、消さずに止める", async () => {
    const { db, repo, create } = await setup();
    const keep = await create("A");
    const drop = await create("B");
    await seedTestOwner(db, "someone-else");
    await db.insert(schema.visits).values({
      id: "foreign",
      ownerId: "someone-else",
      restaurantId: drop.id,
      visitedAt: "2025-01-01T00:00:00.000Z",
      createdAt: "2025-01-01T00:00:00.000Z",
    });
    const before = await dump(db);
    await expect(
      mergeRestaurants(repo, { keep, drop, choices: {}, keepUnrecordedVisits: true }),
    ).rejects.toThrow("付け替えられない記録");
    expect(await dump(db)).toBe(before);
  });

  it.each([
    [true, 6],
    [false, 1],
  ])("履歴のない訪問回数を残すか選べる (%s → %i回)", async (keepUnrecordedVisits, expected) => {
    const { repo, create, reload } = await setup();
    const keep = await create("A", { visited: true, visitCount: 5 });
    const drop = await create("B");
    await repo.visits.addVisit({ restaurantId: drop.id });
    const merged = await mergeRestaurants(repo, {
      keep,
      drop: await reload(drop.id),
      choices: {},
      keepUnrecordedVisits,
    });
    expect(merged.visitCount).toBe(expected);
  });

  it("取り込んだ店をまとめたあとに取り込みを取り消しても、店と訪問は消えない", async () => {
    const { db, repo, create, reload } = await setup();
    const keep = await create("A");
    const drop = await create("B");
    await db.insert(schema.importBatches).values({
      id: "batch",
      ownerId: TEST_OWNER_ID,
      createdAt: "2025-01-01T00:00:00.000Z",
    });
    await db
      .update(schema.restaurants)
      .set({ importBatchId: "batch" })
      .where(eq(schema.restaurants.id, keep.id));
    const visit = await repo.visits.addVisit({ restaurantId: drop.id });
    await mergeRestaurants(repo, {
      keep: await reload(keep.id),
      drop: await reload(drop.id),
      choices: {},
      keepUnrecordedVisits: true,
    });
    await repo.imports.undoBatch("batch");
    expect(await repo.visits.findById(visit.id)).toMatchObject({ restaurantId: keep.id });
  });
});
