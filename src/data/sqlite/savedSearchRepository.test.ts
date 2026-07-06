import { SEARCH_HISTORY_LIMIT, SqliteSavedSearchRepository } from "./savedSearchRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * 探すタブの検索履歴/お気に入り条件 (docs/specs/search-tab.md)。
 */

async function makeRepo(): Promise<SqliteSavedSearchRepository> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return new SqliteSavedSearchRepository(db, async () => TEST_OWNER_ID);
}

describe("SqliteSavedSearchRepository", () => {
  it("records history newest-first and ignores empty criteria", async () => {
    const repo = await makeRepo();
    await repo.addHistory({ nameQuery: "焼鳥" });
    await repo.addHistory({ genreIds: ["ラーメン"] });
    await repo.addHistory({}); // 空条件は記録しない
    await repo.addHistory({ nameQuery: "  " });

    const history = await repo.listHistory();
    expect(history.map((h) => h.criteria)).toEqual([
      { genreIds: ["ラーメン"] },
      { nameQuery: "焼鳥" },
    ]);
  });

  it("dedupes identical criteria by refreshing the timestamp", async () => {
    const repo = await makeRepo();
    await repo.addHistory({ genreIds: ["焼肉"], tagIds: ["b", "a"] });
    await repo.addHistory({ nameQuery: "カフェ" });
    // tagIdsの順序が違っても正準化後は同一条件として扱う
    await repo.addHistory({ tagIds: ["a", "b"], genreIds: ["焼肉"] });

    const history = await repo.listHistory();
    expect(history).toHaveLength(2);
    expect(history[0].criteria).toEqual({ genreIds: ["焼肉"], tagIds: ["a", "b"] });
  });

  it("keeps only the newest entries up to the history limit", async () => {
    const repo = await makeRepo();
    for (let i = 0; i < SEARCH_HISTORY_LIMIT + 3; i++) {
      await repo.addHistory({ nameQuery: `店${i}` });
    }

    const history = await repo.listHistory();
    expect(history).toHaveLength(SEARCH_HISTORY_LIMIT);
    expect(history[0].criteria).toEqual({ nameQuery: `店${SEARCH_HISTORY_LIMIT + 2}` });
  });

  it("saves and deletes favorite criteria sets", async () => {
    const repo = await makeRepo();
    const favorite = await repo.addFavorite("いつもの", {
      areaIds: ["渋谷"],
      hallOfFameOnly: true,
    });

    expect((await repo.listFavorites()).map((f) => f.name)).toEqual(["いつもの"]);
    expect(favorite.criteria).toEqual({ areaIds: ["渋谷"], hallOfFameOnly: true });

    await repo.deleteFavorite(favorite.id);
    expect(await repo.listFavorites()).toEqual([]);
  });

  it("keeps history and favorites independent", async () => {
    const repo = await makeRepo();
    await repo.addHistory({ areaIds: ["新宿"] });
    await repo.addFavorite("新宿セット", { areaIds: ["新宿"] });

    expect(await repo.listHistory()).toHaveLength(1);
    expect(await repo.listFavorites()).toHaveLength(1);
  });

  it("keeps decision condition history separate from search history", async () => {
    const repo = await makeRepo();
    await repo.addHistory({ areaIds: ["渋谷"] });
    await repo.addDecisionHistory({ areaIds: ["渋谷"], excludeVisited: true });

    expect((await repo.listHistory()).map((h) => h.criteria)).toEqual([{ areaIds: ["渋谷"] }]);
    expect((await repo.listDecisionHistory()).map((h) => h.criteria)).toEqual([
      { areaIds: ["渋谷"], excludeVisited: true },
    ]);
  });

  it("saves and deletes favorite decision condition sets", async () => {
    const repo = await makeRepo();
    const favorite = await repo.addDecisionFavorite("未訪問ランチ", {
      budgetMax: 2000,
      tagIds: ["lunch", "friend", "lunch"],
      excludeVisited: true,
      desireLevelMin: 4,
    });

    expect(favorite.criteria).toEqual({
      budgetMax: 2000,
      tagIds: ["friend", "lunch"],
      excludeVisited: true,
      desireLevelMin: 4,
    });
    expect((await repo.listDecisionFavorites()).map((f) => f.name)).toEqual(["未訪問ランチ"]);
    expect(await repo.listFavorites()).toEqual([]);

    await repo.deleteFavorite(favorite.id);
    expect(await repo.listDecisionFavorites()).toEqual([]);
  });
});
