import { listAlternatives } from "@/domain/alternatives";

import { createLocalSqliteRepository } from "./localRepository";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

async function makeRepo() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
  const add = (name: string) => repo.restaurants.create({ name, sourceType: "manual" });
  const history = () => repo.decisions.listHistory({ limit: 50 });
  return { repo, add, history };
}

describe("決定履歴と取り消し (PICK06・PICK07)", () => {
  it("確定した決定だけを新しい順に出し、抽選だけ・中断は含めない", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("A");
    const b = await add("B");
    const first = await repo.decisions.startSession(
      "gacha",
      { visitedOnly: false },
      { draw: { count: 4, method: "uniform" } },
    );
    await repo.decisions.complete(first.id, a.id);
    const second = await repo.decisions.startSession("vote", {}, { participantCount: 3 });
    await repo.decisions.complete(second.id, b.id);
    await repo.decisions.startSession("gacha", {});
    const cancelled = await repo.decisions.startSession("swipe", {});
    await repo.decisions.cancel(cancelled.id);
    await repo.visits.addVisit({ restaurantId: a.id, decisionSessionId: first.id });

    const entries = await history();
    expect(entries.map((entry) => entry.id)).toEqual([second.id, first.id]);
    expect(entries[0]).toMatchObject({ participantCount: 3, undoable: true, visitId: undefined });
    expect(entries[1]).toMatchObject({ drawMethod: "uniform", drawCount: 4, undoable: false });
    expect(entries[1].visitId).toBeDefined();
  });

  it("最新の1回だけを取り消し、二重操作や古い決定への連鎖を起こさない", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("A");
    const b = await add("B");
    const first = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(first.id, a.id);
    const second = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(second.id, b.id);

    expect(await repo.decisions.undo(first.id)).toBe("notLatest");
    expect(await repo.decisions.undo(second.id)).toBe("undone");
    expect(await repo.decisions.undo(second.id)).toBe("alreadyUndone");
    expect(await repo.decisions.undo(first.id)).toBe("notLatest");
    const entries = await history();
    expect(entries.map((entry) => entry.status)).toEqual(["undone", "completed"]);
    expect(entries.some((entry) => entry.undoable)).toBe(false);
    // 提案日時は決める前に戻り、「行った？」は残っている決定についてだけ聞く。
    expect((await repo.restaurants.findById(b.id))?.lastSuggestedAt).toBeUndefined();
    expect((await repo.visits.findPendingRecordPrompt())?.id).toBe(first.id);
    await expect(repo.visits.recordDecidedVisit(second.id)).rejects.toThrow("decided session");
  });

  it("取り消したあとに決め直すと新しい決定になり、取り消した行は残る", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("A");
    const b = await add("B");
    const session = await repo.decisions.startSession(
      "gacha",
      {},
      {
        draw: { count: 2, method: "standard" },
      },
    );
    expect(await repo.decisions.complete(session.id, a.id)).toBe(session.id);
    expect(await repo.decisions.complete(session.id, a.id)).toBe(session.id);
    expect(await history()).toHaveLength(1);

    await repo.decisions.undo(session.id);
    const next = await repo.decisions.complete(session.id, b.id);
    expect(next).not.toBe(session.id);
    expect((await history()).map((entry) => [entry.status, entry.restaurant?.name])).toEqual([
      ["completed", "B"],
      ["undone", "A"],
    ]);
  });

  it("訪問記録は残して決定だけを取り消す", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("A");
    const session = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(session.id, a.id);
    const { visit } = await repo.visits.recordDecidedVisit(session.id);

    await repo.decisions.undo(session.id);
    expect((await repo.visits.findBySession(session.id))?.id).toBe(visit.id);
    expect((await repo.restaurants.findById(a.id))?.visitCount).toBe(1);
    expect((await history())[0]).toMatchObject({ status: "undone", visitId: visit.id });
  });

  it("満席の決め直しは、代わりが決まったときだけ元を差し替え、取り消しても元へ戻さない", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("A");
    const b = await add("B");
    const session = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(session.id, a.id);
    const retry = await repo.decisions.startSession(
      "gacha",
      {},
      {
        excludeIds: [a.id],
        replacesSessionId: session.id,
      },
    );
    expect((await history()).map((entry) => entry.status)).toEqual(["completed"]);
    await repo.decisions.complete(retry.id, b.id);
    expect((await history()).map((entry) => entry.status)).toEqual(["completed", "replaced"]);

    await repo.decisions.undo(retry.id);
    expect((await history()).map((entry) => entry.status)).toEqual(["undone", "replaced"]);
    expect(await repo.visits.findPendingRecordPrompt()).toBeNull();
  });

  it("取り消した投票は、決めた店も含めて候補に戻せる", async () => {
    const { repo, add } = await makeRepo();
    const a = await add("A");
    const b = await add("B");
    const session = await repo.decisions.startSession("vote", {}, { participantCount: 2 });
    await repo.decisions.castVote(session.id, a.id);
    await repo.decisions.complete(session.id, a.id);
    await repo.decisions.undo(session.id);
    expect(listAlternatives(await repo.decisions.getSession(session.id)).ids).toEqual([a.id, b.id]);
    const next = await repo.decisions.decideAlternative(session.id, b.id);
    expect((await repo.decisions.getSession(next)).replacesSessionId).toBeUndefined();
  });

  it("ゴミ箱の店は開けない印を付け、完全に消した店の情報は残さない", async () => {
    const { repo, add, history } = await makeRepo();
    const a = await add("消す店");
    const session = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(session.id, a.id);
    await repo.trash.trashRestaurants([a.id]);
    expect((await history())[0].restaurant).toMatchObject({ inTrash: true });
    await repo.trash.purgeRestaurants([a.id]);
    const [entry] = await history();
    expect(entry.restaurant).toBeUndefined();
    expect(JSON.stringify(entry)).not.toContain("消す店");
  });

  it("1文の変数の上限を超える数の候補でも、全店を記録する", async () => {
    const { repo, add } = await makeRepo();
    for (let index = 0; index < 1100; index += 1) await add(`店${index}`);
    const session = await repo.decisions.startSession(
      "gacha",
      {},
      {
        draw: { count: 1, method: "uniform" },
      },
    );
    expect(session.candidates).toHaveLength(1100);
  });

  it("旧版の決定は、方式や入口を推定せずに引き継ぐ (0021)", async () => {
    const { db, sqlite, upgrade } = createOldTestDb(20);
    await seedTestOwner(db);
    sqlite
      .prepare(
        `INSERT INTO decision_sessions (id, owner_id, mode, status, filters, created_at, completed_at)
         VALUES ('old', ?, 'gacha', 'completed', NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      )
      .run(TEST_OWNER_ID);
    upgrade();
    const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
    const [entry] = await repo.decisions.listHistory({ limit: 10 });
    expect(entry).toMatchObject({ id: "old", status: "completed", undoable: true });
    expect([entry.drawMethod, entry.origin, entry.filters]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
