import { eq } from "drizzle-orm";

import { NORMAL_PIN_ID } from "@/domain/pins";
import { SEARCH_KEY_VERSION } from "@/domain/searchText";
import { buildRestaurantsCsv } from "@/services/csv/exportCsv";

import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { SqlitePinRepository } from "./pinRepository";
import { recentVisitCutoff } from "./criteriaConditions";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { restaurants as table } from "./schema";
import { rebuildSearchKeys } from "./searchKeys";
import { SqliteSettingsRepository } from "./settingsRepository";
import { SqliteTagRepository } from "./tagRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

const owner = async () => TEST_OWNER_ID;

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const lists = new SqliteListRepository(db, owner);
  const restaurants = new SqliteRestaurantRepository(db, owner, () => lists.getActiveList());
  const add = (name: string, sourceUrl?: string) =>
    restaurants.create({ name, sourceUrl, sourceType: "manual" });
  const pins = new SqlitePinRepository(db, owner);
  const pin = (id: string, pinned: boolean) =>
    pins.setPins(id, [{ pinId: NORMAL_PIN_ID, pinned }]);
  return { db, lists, restaurants, add, pin };
}

describe("ピン留め", () => {
  it("新しく留めた順に並び、再送で順序が変わらず、ほかの状態にも触れない", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"] });
    try {
      const { restaurants, add, pin } = await setup();
      const a = await add("A");
      const b = await add("B");
      await restaurants.setFavorite(b.id, true);
      const c = await add("C");
      await restaurants.update(c.id, { hallOfFame: true });
      const before = await restaurants.findById(c.id);
      await pin(a.id, true);
      jest.advanceTimersByTime(1000);
      await pin(c.id, true);
      jest.advanceTimersByTime(1000);
      await pin(a.id, true);
      expect((await restaurants.listPinned()).map((r) => r.name)).toEqual(["C", "A"]);
      expect((await restaurants.countPinned()).all).toBe(2);
      const after = await restaurants.findById(c.id);
      expect({ ...after, pinnedAt: undefined, pinRelease: undefined }).toEqual(before);

      await restaurants.setArchived(a.id, true);
      expect((await restaurants.countPinned()).all).toBe(1);
      await restaurants.setArchived(a.id, false);
      expect((await restaurants.countPinned()).all).toBe(2);
      await pin(c.id, false);
      expect(await restaurants.findById(c.id)).toMatchObject({ hallOfFame: true, pinnedAt: undefined });
    } finally {
      jest.useRealTimers();
    }
  });

  it("いまのリストの分だけ出し、リストを消してもピンは残る", async () => {
    const { lists, restaurants, add, pin } = await setup();
    const a = await add("A");
    const b = await add("B");
    await pin(a.id, true);
    await pin(b.id, true);
    const list = await lists.createList("京都旅行");
    await lists.addRestaurantsToList(list.id, [a.id]);
    await lists.setActiveListId(list.id);
    expect((await restaurants.listPinned()).map((r) => r.id)).toEqual([a.id]);
    await lists.deleteList(list.id);
    expect((await restaurants.countPinned()).all).toBe(2);
  });
});

describe("候補の絞り込み", () => {
  it("閉業・休業は候補から外れ、検索には残る", async () => {
    const { restaurants, add } = await setup();
    const a = await add("A");
    await add("B");
    await restaurants.update(a.id, { businessStatus: "closed" });
    expect((await restaurants.pickCandidates({})).map((r) => r.name)).toEqual(["B"]);
    expect(await restaurants.countCandidates({})).toBe(1);
    expect(await restaurants.search({ nameQuery: "a" })).toHaveLength(1);
    await restaurants.update(a.id, { businessStatus: undefined });
    expect(await restaurants.countCandidates({})).toBe(2);
  });

  it("渡した集合より広がらず、空の集合は0件", async () => {
    const { restaurants, add } = await setup();
    const a = await add("A");
    const b = await add("B");
    await add("C");
    const scope = { restaurantIds: [a.id, b.id], excludeIds: [b.id] };
    expect((await restaurants.pickCandidates({}, scope)).map((r) => r.id)).toEqual([a.id]);
    expect(await restaurants.countCandidates({}, { restaurantIds: [] })).toBe(0);
  });

  it("予算未設定は既定で含み、指定時だけ除く", async () => {
    const { restaurants, add } = await setup();
    const priced = await add("安い");
    await restaurants.update(priced.id, { priceRange: "3000" });
    await add("未設定");
    const free = await add("自由文字");
    await restaurants.update(free.id, { priceRange: "お手頃" });
    expect(await restaurants.countCandidates({ budgetMax: 5000 })).toBe(3);
    expect(await restaurants.countCandidates({ budgetMax: 5000, excludeUnknownBudget: true })).toBe(1);
    expect(await restaurants.search({ budgetMax: 5000, excludeUnknownBudget: true })).toHaveLength(1);
    expect(await restaurants.countCandidates({ excludeUnknownBudget: true })).toBe(3);
  });

  it("最近行った店を暦日で除き、訪問日不明は残す", async () => {
    const { restaurants, add } = await setup();
    const now = new Date();
    const daysAgo = (days: number) =>
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12).toISOString();
    const inside = await add("6日前");
    await restaurants.update(inside.id, { lastVisitedAt: daysAgo(6), visited: true });
    const outside = await add("7日前");
    await restaurants.update(outside.id, { lastVisitedAt: daysAgo(7), visited: true });
    const unknown = await add("日付不明");
    await restaurants.update(unknown.id, { visited: true });
    const names = (await restaurants.pickCandidates({ recentVisitDays: 7 })).map((r) => r.name);
    expect(names.sort()).toEqual(["7日前", "日付不明"].sort());
    expect(recentVisitCutoff(1, new Date(2026, 6, 10, 23, 30))).toBe(new Date(2026, 6, 10).toISOString());
  });
});

describe("検索と重複候補", () => {
  it("すべての項目では住所・メモ・ラベルに一致し、店名のみでは広がらない", async () => {
    const { db, restaurants, add } = await setup();
    const tags = new SqliteTagRepository(db, owner);
    const memo = await add("A");
    await restaurants.update(memo.id, { memo: "オムライスが有名" });
    await restaurants.update(memo.id, { address: "渋谷区" }); // 片方だけの更新でもう片方を失わない
    const tagged = await add("B");
    const tag = await tags.createTag("おむらいす", "custom");
    await tags.setRestaurantTags(tagged.id, [tag.id]);
    await add("C");
    const names = async (criteria: Parameters<typeof restaurants.search>[0]) =>
      (await restaurants.search(criteria)).map((r) => r.name).sort();
    expect(await names({ nameQuery: "オムライス" })).toEqual([]);
    expect(await names({ nameQuery: "オムライス", searchScope: "all" })).toEqual(["A", "B"]);
    expect(await names({ nameQuery: "渋谷", searchScope: "all" })).toEqual(["A"]);
  });

  it("追加URLも重複として見つけ、同名の店はすべて候補に出す", async () => {
    const { restaurants, add } = await setup();
    const a = await add("とり吉", "https://tabelog.com/1");
    await restaurants.update(a.id, { extraUrls: ["http://instagram.com/p/1?utm_source=x"] });
    await add("トリ 吉");
    expect((await restaurants.findByNormalizedUrl("https://instagram.com/p/1"))?.id).toBe(a.id);
    expect(await restaurants.findByName("ﾄﾘ吉")).toHaveLength(2);
    expect(await restaurants.findByName(" ")).toEqual([]);
  });

  it("旧バージョンの検索キーを作り直しても更新日時は変わらない", async () => {
    const { db, restaurants, add } = await setup();
    const a = await add("トリ 吉");
    await db.update(table).set({ searchName: "トリ 吉", searchText: "", memo: "田中" }).where(eq(table.id, a.id));
    await rebuildSearchKeys(db, TEST_OWNER_ID);
    expect(await restaurants.search({ nameQuery: "とり吉" })).toHaveLength(1);
    expect(await restaurants.search({ nameQuery: "田中", searchScope: "all" })).toHaveLength(1);
    expect((await restaurants.findById(a.id))?.updatedAt).toBe(a.updatedAt);
  });
});

describe("書き出しと設定", () => {
  it("電話・営業状態・ピン留めがCSVで往復し、かな違いの店を取りこぼさない", async () => {
    const { restaurants, add, pin } = await setup();
    const a = await add("とり吉");
    await restaurants.update(a.id, { phone: "03-1234-5678", businessStatus: "suspended", memo: "田中" });
    await pin(a.id, true);
    await add("トリ吉");
    const exported = await restaurants.list({ includeVisited: true });
    const target = await setup();
    const imports = new SqliteImportRepository(target.db, owner);
    const result = await imports.importBackup(await imports.parseCsv(buildRestaurantsCsv(exported)));
    expect(result.created).toBe(2);
    const [restored] = await target.restaurants.listPinned();
    const pinned = exported.find((r) => r.pinnedAt)!;
    expect(restored).toMatchObject({ phone: "03-1234-5678", businessStatus: "suspended", pinnedAt: pinned.pinnedAt });
    expect(await target.restaurants.search({ nameQuery: "田中", searchScope: "all" })).toHaveLength(1);
  });

  it("表示設定は1項目ずつ書き換え、壊れた値は既定に戻す", async () => {
    const { db } = await setup();
    const settings = new SqliteSettingsRepository(db, owner);
    expect(await settings.getPreferences()).toEqual({});
    await Promise.all([
      settings.setPreference("reduceMotion", true),
      settings.setPreference("recentTagIds", ["a'b", "c"]),
      settings.setPreference("searchKeyVersion", SEARCH_KEY_VERSION),
    ]);
    await settings.setPreference("reduceMotion", undefined);
    expect(await settings.getPreferences()).toEqual({
      recentTagIds: ["a'b", "c"],
      searchKeyVersion: SEARCH_KEY_VERSION,
    });
  });
});
