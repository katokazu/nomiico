import { LabelMergeConflictError } from "@/domain/labelMerge";

import { createLocalSqliteRepository } from "./localRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
  const from = await repo.genres.createGenre("らーめん");
  const to = await repo.genres.createGenre("ラーメン", "restaurant");
  const add = async (name: string, ids: string[]) => {
    const shop = await repo.restaurants.create({ name, sourceType: "manual" });
    await repo.genres.setRestaurantGenres(shop.id, ids);
    return shop;
  };
  const merge = (resolutions = {}) =>
    repo.transaction(() => repo.conditions.mergeLabels("genre", from.id, to.id, resolutions));
  const names = async (id: string) =>
    (await repo.restaurants.findById(id))?.genres.map(({ name }) => name);
  return { repo, from, to, add, merge, names };
}

describe("ラベルの統合 (UX07)", () => {
  it("店・ゴミ箱・条件・履歴・下書き・初期値・テンプレートを、重ねずに付け替える", async () => {
    const { repo, from, to, add, merge, names } = await setup();
    const one = await add("A", [from.id]);
    const both = await add("B", [from.id, to.id]);
    const trashed = await add("C", [from.id]);
    await repo.transaction(() => repo.trash.trashRestaurants([trashed.id]));
    await repo.savedSearches.addFavorite("昼", { genreIds: [from.id, to.id] });
    await repo.savedSearches.addDecisionFavorite("夜", { excludeGenreIds: [from.id] });
    await repo.savedSearches.addHistory({ genreIds: [to.id] });
    await repo.savedSearches.addHistory({ genreIds: [from.id] });
    const label = { id: from.id, name: from.name };
    await repo.drafts.create({ memo: "x", form: { version: 1, genres: [label] } });
    await repo.settings.setPreference("formDefaults", { genres: [label] });
    await repo.settings.setPreference("formTemplates", [
      { id: "t", name: "会社ランチ", preset: { genres: [label, { id: to.id, name: to.name }] } },
    ]);
    await repo.settings.setPreference("lastGacha", {
      filter: { genreIds: [from.id] },
      drawMode: "single",
    });

    expect(await repo.conditions.previewLabelMerge("genre", from.id, to.id)).toEqual({
      restaurantCount: 2,
      alreadyBoth: 1,
      usages: ["昼", "夜", "前回のガチャの条件"].map((name) => expect.objectContaining({ name })),
      conflicts: [],
      droppedHistory: 0,
      draftCount: 1,
      templateNames: ["登録画面の初期値", "テンプレート「会社ランチ」"],
    });
    await merge();

    expect(await names(one.id)).toEqual(["ラーメン"]);
    expect(await names(both.id)).toEqual(["ラーメン"]);
    expect((await repo.genres.listGenres()).map(({ name }) => name)).toEqual(["ラーメン"]);
    await repo.transaction(() => repo.trash.restoreRestaurants([trashed.id]));
    expect(await names(trashed.id)).toEqual(["ラーメン"]);

    expect((await repo.savedSearches.listFavorites())[0].criteria).toEqual({ genreIds: [to.id] });
    expect((await repo.savedSearches.listDecisionFavorites())[0].criteria).toMatchObject({
      excludeGenreIds: [to.id],
    });
    expect(await repo.savedSearches.listHistory()).toHaveLength(1);
    const kept = [{ id: to.id, name: "ラーメン" }];
    expect((await repo.drafts.list())[0].form?.genres).toEqual(kept);
    expect(await repo.settings.getPreferences()).toMatchObject({
      formDefaults: { genres: kept },
      formTemplates: [{ preset: { genres: kept } }],
      lastGacha: { filter: { genreIds: [to.id] }, drawMode: "single" },
    });
  });

  it("含むと除外が衝突する条件は、どちらを残すか決めるまで何も変えない", async () => {
    const { repo, from, to, add, merge, names } = await setup();
    const shop = await add("A", [from.id]);
    const saved = await repo.savedSearches.addFavorite("昼", {
      genreIds: [from.id],
      excludeGenreIds: [to.id],
    });
    await repo.savedSearches.addHistory({ genreIds: [to.id], excludeGenreIds: [from.id] });
    expect(await repo.conditions.previewLabelMerge("genre", from.id, to.id)).toMatchObject({
      conflicts: [{ key: saved.id, name: "昼" }],
      droppedHistory: 1,
    });
    await expect(merge()).rejects.toBeInstanceOf(LabelMergeConflictError);
    expect(await names(shop.id)).toEqual(["らーめん"]);
    expect(await repo.savedSearches.listHistory()).toHaveLength(1);

    await merge({ [saved.id]: "include" });
    expect((await repo.savedSearches.listFavorites())[0].criteria).toEqual({ genreIds: [to.id] });
    expect(await repo.savedSearches.listHistory()).toEqual([]);
    // 同じ操作のやり直しは、対象が無いので失敗する。
    await expect(merge()).rejects.toThrow("label not found");
  });

  it("エリアとタグも同じように付け替え、すべて一致の条件は1つに縮める", async () => {
    const { repo, add } = await setup();
    const shop = await add("A", []);
    const [a, b] = [await repo.areas.createArea("しぶや"), await repo.areas.createArea("渋谷")];
    const [s, t] = [
      await repo.tags.createTag("ひとり", "custom"),
      await repo.tags.createTag("一人", "custom"),
    ];
    await repo.areas.setRestaurantAreas(shop.id, [a.id]);
    await repo.tags.setRestaurantTags(shop.id, [s.id]);
    await repo.savedSearches.addFavorite("両方", { tagIds: [s.id, t.id], tagMatch: "all" });
    await repo.transaction(() => repo.conditions.mergeLabels("area", a.id, b.id));
    await repo.transaction(() => repo.conditions.mergeLabels("tag", s.id, t.id));
    expect(await repo.restaurants.findById(shop.id)).toMatchObject({
      areas: [{ name: "渋谷" }],
      tags: [{ name: "一人" }],
    });
    expect((await repo.savedSearches.listFavorites())[0].criteria).toEqual({ tagIds: [t.id] });
  });
});
