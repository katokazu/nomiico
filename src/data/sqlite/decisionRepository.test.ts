import { listAlternatives } from "@/domain/alternatives";

import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

describe("SqliteDecisionRepository", () => {
  async function makeRepos() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const owner = async () => TEST_OWNER_ID;
    const restaurants = new SqliteRestaurantRepository(db, owner);
    const decisions = new SqliteDecisionRepository(db, restaurants, owner);
    return { restaurants, decisions };
  }

  it("starts a gacha session with scored candidates from the saved pool", async () => {
    const { restaurants, decisions } = await makeRepos();
    await restaurants.create({ name: "候補1", sourceType: "manual", desireLevel: 5 });
    await restaurants.create({ name: "候補2", sourceType: "manual", desireLevel: 1 });

    const session = await decisions.startSession("gacha", {});
    expect(session.status).toBe("active");
    expect(session.candidates).toHaveLength(2);
    expect(session.candidates.every((c) => typeof c.score === "number")).toBe(true);
  });

  it("cancels the previous active session when a new one starts", async () => {
    const { restaurants, decisions } = await makeRepos();
    await restaurants.create({ name: "候補1", sourceType: "manual" });

    const first = await decisions.startSession("gacha", {});
    await decisions.startSession("gacha", {});

    const reloadedFirst = await decisions.getSession(first.id);
    expect(reloadedFirst.status).toBe("cancelled");
  });

  it("records swipe results and returns the kept set", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "スワイプA", sourceType: "manual" });
    const b = await restaurants.create({ name: "スワイプB", sourceType: "manual" });

    const session = await decisions.startSession("swipe", {});
    await decisions.recordSwipe(session.id, a.id, "kept");
    await decisions.recordSwipe(session.id, b.id, "rejected");

    const kept = await decisions.keptCandidates(session.id);
    expect(kept.map((r) => r.id)).toEqual([a.id]);
  });

  it("removes a candidate from the kept set when the swipe is undone to pending", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "スワイプA", sourceType: "manual" });

    const session = await decisions.startSession("swipe", {});
    await decisions.recordSwipe(session.id, a.id, "kept");
    await decisions.recordSwipe(session.id, a.id, "pending");

    expect(await decisions.keptCandidates(session.id)).toHaveLength(0);
  });

  it("tallies votes for みんなで・投票制", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "投票A", sourceType: "manual" });

    const session = await decisions.startSession("vote", {}, { participantCount: 3 });
    await decisions.castVote(session.id, a.id);
    await decisions.castVote(session.id, a.id);

    const reloaded = await decisions.getSession(session.id);
    expect(reloaded.candidates.find((c) => c.restaurantId === a.id)?.tally).toBe(2);
  });

  it("limits group session candidates to the highest scored restaurants", async () => {
    const { restaurants, decisions } = await makeRepos();
    const low = await restaurants.create({ name: "低スコア", sourceType: "manual", desireLevel: 1 });
    const high = await restaurants.create({ name: "高スコア", sourceType: "manual", desireLevel: 5 });
    const middle = await restaurants.create({ name: "中スコア", sourceType: "manual", desireLevel: 4 });

    const session = await decisions.startSession("vote", {}, {
      participantCount: 3,
      candidateLimit: 2,
    });

    expect(session.candidates).toHaveLength(2);
    expect(session.candidates.map((candidate) => candidate.restaurantId).sort()).toEqual(
      [high.id, middle.id].sort(),
    );
    expect(session.candidates.some((candidate) => candidate.restaurantId === low.id)).toBe(false);
  });

  it("adds ranking points in ranked order for みんなで・順位制", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "順位A", sourceType: "manual" });
    const b = await restaurants.create({ name: "順位B", sourceType: "manual" });
    const c = await restaurants.create({ name: "順位C", sourceType: "manual" });

    const session = await decisions.startSession("ranking", {}, { participantCount: 2 });
    await decisions.castRanking(session.id, [b.id, a.id, c.id]); // 3/2/1点
    await decisions.castRanking(session.id, [a.id, b.id, c.id]); // 3/2/1点

    const reloaded = await decisions.getSession(session.id);
    const tallyOf = (id: string) =>
      reloaded.candidates.find((candidate) => candidate.restaurantId === id)?.tally;
    expect(tallyOf(a.id)).toBe(5);
    expect(tallyOf(b.id)).toBe(5);
    expect(tallyOf(c.id)).toBe(2);
  });

  it("completes a session and updates last_suggested_at on the decided restaurant", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "決定される店", sourceType: "manual" });
    const session = await decisions.startSession("gacha", {});

    await decisions.complete(session.id, a.id);

    const completedSession = await decisions.getSession(session.id);
    expect(completedSession.status).toBe("completed");
    expect(completedSession.decidedRestaurantId).toBe(a.id);

    const updatedRestaurant = await restaurants.findById(a.id);
    expect(updatedRestaurant?.lastSuggestedAt).toBeTruthy();
  });

  it("渡した集合の中だけから、今回外す店を除いて候補にする (B10・G8)", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "A", sourceType: "manual" });
    const b = await restaurants.create({ name: "B", sourceType: "manual" });
    await restaurants.create({ name: "集合の外", sourceType: "manual" });

    const session = await decisions.startSession("gacha", {}, {
      restaurantIds: [a.id, b.id],
      excludeIds: [a.id],
    });
    expect(session.candidates.map((candidate) => candidate.restaurantId)).toEqual([b.id]);
    expect((await decisions.startSession("gacha", {}, { restaurantIds: [] })).candidates).toEqual(
      [],
    );
  });

  it("満席で決め直すと、元の決定は残して記録うながしだけを止め、残りの集計を引き継ぐ (G8)", async () => {
    const { restaurants, decisions } = await makeRepos();
    const a = await restaurants.create({ name: "A", sourceType: "manual" });
    const b = await restaurants.create({ name: "B", sourceType: "manual" });
    const c = await restaurants.create({ name: "C", sourceType: "manual" });
    const session = await decisions.startSession("vote", {}, { participantCount: 3 });
    await decisions.castVote(session.id, a.id);
    await decisions.castVote(session.id, a.id);
    await decisions.castVote(session.id, b.id);
    await decisions.complete(session.id, a.id);

    const first = listAlternatives(await decisions.getSession(session.id));
    expect(first).toEqual({ ids: [b.id, c.id], leaders: [b.id] });

    const nextId = await decisions.decideAlternative(session.id, b.id);
    const previous = await decisions.getSession(session.id);
    expect(previous).toMatchObject({ status: "completed", decidedRestaurantId: a.id });
    expect(previous.recordPromptDismissedAt).toBeDefined();

    const next = await decisions.getSession(nextId);
    expect(next).toMatchObject({ mode: "vote", status: "completed", decidedRestaurantId: b.id });
    expect(next.candidates).toHaveLength(2);
    expect(listAlternatives(next).ids).toEqual([c.id]);
  });
});
