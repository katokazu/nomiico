import { eq } from "drizzle-orm";

import { NORMAL_PIN_ID, resolvePinRelease } from "@/domain/pins";
import type { SmartCriteria } from "@/domain/smartList";
import type { Shortcut } from "@/domain/shortcuts";
import { saveRestaurantForm } from "@/services/registration/registration";
import { intakeShare } from "@/services/registration/shareIntake";
import { planShortcut } from "@/services/shortcuts";
import { emptyFormValues } from "@/domain/restaurantForm";

import { createLocalSqliteRepository } from "./localRepository";
import { lists, restaurantLists, restaurants } from "./schema";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("crypto").randomUUID() }));

const owner = async () => TEST_OWNER_ID;
const NOW = new Date(2026, 11, 25, 18);
const daysAgo = (days: number) => new Date(2026, 11, 25 - days, 12).toISOString();

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, owner);
  const add = async (name: string, savedDaysAgo = 0) => {
    const created = await repo.restaurants.create({ name, sourceType: "manual" });
    await db
      .update(restaurants)
      .set({ createdAt: daysAgo(savedDaysAgo) })
      .where(eq(restaurants.id, created.id));
    return created;
  };
  const smart = async (criteria: SmartCriteria, name = "条件") => {
    const list = await repo.lists.createList(name, undefined, undefined, criteria);
    await repo.lists.setActiveListId(list.id);
    return list;
  };
  const names = async () =>
    (await repo.restaurants.list({ includeVisited: true })).map(({ name }) => name).sort();
  return { db, repo, add, smart, names };
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"], now: NOW });
});
afterEach(() => jest.useRealTimers());

describe("スマートリスト (PLUS01)", () => {
  it("旧DBの固定リストは、所属も切り替えもそのまま使える", async () => {
    const { db, sqlite, upgrade } = createOldTestDb(21);
    sqlite.exec(`INSERT INTO app_user (id, created_at) VALUES ('${TEST_OWNER_ID}', '2026-01-01');
      INSERT INTO restaurants (id, owner_id, name, source_type, created_at, updated_at)
      VALUES ('r1', '${TEST_OWNER_ID}', 'とり吉', 'manual', '2026-01-01', '2026-01-01'),
             ('r2', '${TEST_OWNER_ID}', '餃子食堂', 'manual', '2026-01-01', '2026-01-01');
      INSERT INTO lists (id, owner_id, name, created_at, updated_at)
      VALUES ('l1', '${TEST_OWNER_ID}', '京都', '2026-01-01', '2026-01-01');
      INSERT INTO restaurant_lists (restaurant_id, list_id, added_at) VALUES ('r1', 'l1', '2026-01-01');`);
    upgrade();
    const repo = createLocalSqliteRepository(db, owner);
    const [list] = await repo.lists.listListsWithCounts();
    expect(list).toEqual({ id: "l1", name: "京都", restaurantCount: 1 });
    await repo.lists.setActiveListId("l1");
    expect((await repo.restaurants.list({ includeVisited: true })).map(({ id }) => id)).toEqual(["r1"]);
  });

  it("保存・探す・候補・ピン・ホームが同じ店になり、訪問や編集で中身が変わる", async () => {
    const { repo, add, smart, names } = await setup();
    const old = await add("寝かせた店", 100);
    await add("最近の店", 5);
    await repo.pins.setPins(old.id, [{ pinId: NORMAL_PIN_ID, pinned: true }]);
    const list = await smart({ savedDaysMin: 90, excludeVisited: true });

    expect(await names()).toEqual(["寝かせた店"]);
    expect(await repo.restaurants.countSearch({})).toBe(1);
    expect(await repo.restaurants.countCandidates({})).toBe(1);
    expect((await repo.restaurants.countPinned()).all).toBe(1);
    expect(await repo.restaurants.listForHome("recentlySaved", 5)).toHaveLength(1);
    expect((await repo.lists.listListsWithCounts())[0].restaurantCount).toBe(1);
    expect(await repo.restaurants.isInActiveList(old.id)).toBe(true);

    await repo.visits.addVisit({ restaurantId: old.id });
    expect(await names()).toEqual([]);
    // 条件に合わなくなっても、全店舗へは広がらない。
    expect(await repo.restaurants.countCandidates({})).toBe(0);
    expect(await repo.restaurants.isInActiveList(old.id)).toBe(false);

    await repo.lists.updateList(list.id, { criteria: {} });
    expect(await names()).toEqual(["寝かせた店", "最近の店"]);
  });

  it("日付の条件は端末の暦で数え、開き直すだけで変わる", async () => {
    const { repo, add, smart, names } = await setup();
    await add("89日前", 89);
    await add("90日前", 90);
    await smart({ savedDaysMin: 90 });
    expect(await names()).toEqual(["90日前"]);
    jest.setSystemTime(new Date(2026, 11, 26, 0, 1));
    expect(await names()).toEqual(["89日前", "90日前"]);

    await repo.lists.setActiveListId(null);
    await smart({ savedThisMonth: true }, "今月");
    await add("今日の店");
    await add("先月の店", 25);
    expect(await names()).toEqual(["今日の店"]);
    jest.setSystemTime(new Date(2027, 0, 1, 0, 1));
    expect(await names()).toEqual([]);
  });

  it("最後の訪問からの日数では、未訪問と日付の分からない店を含めない", async () => {
    const { repo, add, smart, names } = await setup();
    const visited = await add("半年前に行った店", 300);
    const recent = await add("先週行った店", 300);
    const unknown = await add("日付の分からない店", 300);
    await add("未訪問の店", 300);
    await repo.visits.addVisit({ restaurantId: visited.id, visitedAt: daysAgo(200), rating: 5 });
    await repo.visits.addVisit({ restaurantId: recent.id, visitedAt: daysAgo(7) });
    await repo.restaurants.update(unknown.id, { visited: true });
    await smart({ lastVisitDaysMin: 180 });
    expect(await names()).toEqual(["半年前に行った店"]);
  });

  it("ピン・キーワードを条件にでき、期限が切れると外れる", async () => {
    const { repo, add, smart, names } = await setup();
    const red = await repo.pins.createType({ name: "今週行く", color: "red", icon: "pin" });
    const a = await add("とり吉");
    await add("とり銀");
    await repo.pins.setPins(a.id, [
      { pinId: red.id, pinned: true, release: resolvePinRelease("tomorrow", new Date()) },
    ]);
    await smart({ pinIds: [red.id], nameQuery: "とり" });
    expect(await names()).toEqual(["とり吉"]);
    jest.setSystemTime(new Date(2026, 11, 27));
    expect(await names()).toEqual([]);
  });

  it("参照先のラベルを消すと0件で止まり、除外が消えて広がることもない", async () => {
    const { repo, add, smart, names } = await setup();
    const tag = await repo.tags.createTag("静か", "custom");
    const other = await repo.tags.createTag("個室", "custom");
    const a = await add("A");
    await repo.tags.setRestaurantTags(a.id, [other.id]);
    const list = await smart({ tagIds: [tag.id, other.id] }, "落ち着いた店");
    expect(await names()).toEqual(["A"]);
    expect(await repo.conditions.listUsages("tag", tag.id)).toEqual([
      { place: "smartList", name: "落ち着いた店" },
    ]);
    await repo.tags.deleteTag(tag.id);
    expect(await names()).toEqual([]);
    await repo.lists.updateList(list.id, { criteria: { excludeTagIds: [tag.id] } });
    expect(await names()).toEqual([]);
  });

  it("読めない条件は書き換えずに0件で止める", async () => {
    const { db, repo, add, smart, names } = await setup();
    await add("A");
    const list = await smart({});
    const rule = JSON.stringify({ version: 99, criteria: { future: true } });
    await db.update(lists).set({ rule }).where(eq(lists.id, list.id));
    expect(await names()).toEqual([]);
    expect((await repo.lists.getActiveList())?.smart?.unreadable).toBe(true);
    const from = await repo.tags.createTag("x", "custom");
    const to = await repo.tags.createTag("y", "custom");
    await repo.conditions.mergeLabels("tag", from.id, to.id);
    const [row] = await db.select().from(lists).where(eq(lists.id, list.id));
    expect(row.rule).toBe(rule);
  });

  it("保存や共有で手の所属を作らず、合わない店は一覧の外にあると分かる", async () => {
    const { db, repo, smart } = await setup();
    const list = await smart({ favoriteOnly: true });
    const saved = await saveRestaurantForm(repo, {
      values: { ...emptyFormValues(), name: "新しい店" },
      listIds: [list.id],
    });
    expect(await repo.restaurants.isInActiveList(saved.id)).toBe(false);
    const shared = await intakeShare(repo, { text: "とり吉\n東京都渋谷区神南1-1-1\n03-1234-5678" });
    if (shared.kind === "restaurant") expect(shared.list).toBeNull();
    await repo.lists.addRestaurantsToList(list.id, [saved.id]);
    expect(await db.select().from(restaurantLists)).toEqual([]);
    expect(await repo.restaurants.findById(saved.id)).not.toBeNull();
  });

  it("固定リストを条件のリストに変えない", async () => {
    const { repo } = await setup();
    const fixed = await repo.lists.createList("京都");
    await expect(repo.lists.updateList(fixed.id, { criteria: {} })).rejects.toThrow("not found");
  });
});

describe("ショートカット (UX03)", () => {
  const shortcut = (patch: Partial<Shortcut>): Shortcut => ({
    id: "s1",
    version: 1,
    name: "会社ランチ",
    criteria: {},
    target: "gacha",
    draw: { count: 3, method: "uniform" },
    ...patch,
  });

  it("実行した時点の店を対象にし、選んでいるリストとは AND になる", async () => {
    const { repo, add, smart } = await setup();
    const a = await add("とり吉", 100);
    await add("とり銀");
    const s = shortcut({ criteria: { nameQuery: "とり" } });
    expect(await planShortcut(repo, s)).toMatchObject({ kind: "gacha", autoStart: true });
    await smart({ savedDaysMin: 90 });
    expect(await planShortcut(repo, s)).toMatchObject({ restaurantIds: [a.id] });
    await repo.restaurants.setArchived(a.id, true);
    // 0件なら抽選を始めず、条件の画面で止まる。
    expect(await planShortcut(repo, s)).toMatchObject({ restaurantIds: [], autoStart: false });
  });

  it("参照先のラベルが消えたら実行せず、統合したら付け替わる", async () => {
    const { repo, add } = await setup();
    await add("A");
    const from = await repo.tags.createTag("ひとり", "custom");
    const to = await repo.tags.createTag("一人で", "custom");
    await repo.settings.setPreference("shortcuts", [
      shortcut({ criteria: { tagIds: [from.id] } }),
      shortcut({ id: "s2", name: "除外", criteria: { excludeTagIds: [from.id] }, target: "list" }),
    ]);
    expect((await repo.conditions.listUsages("tag", from.id)).map(({ name }) => name)).toEqual([
      "会社ランチ",
      "除外",
    ]);
    await repo.conditions.mergeLabels("tag", from.id, to.id);
    const saved = (await repo.settings.getPreferences()).shortcuts!;
    expect(saved.map(({ criteria }) => criteria)).toEqual([
      { tagIds: [to.id] },
      { excludeTagIds: [to.id] },
    ]);
    expect(await planShortcut(repo, saved[1])).toEqual({ kind: "list" });
    await repo.tags.deleteTag(to.id);
    expect(await planShortcut(repo, saved[1])).toEqual({ kind: "needsFix" });
  });
});

describe("工程2の件数と期限", () => {
  it("countSearch は検索結果の件数と一致する", async () => {
    const { repo, add } = await setup();
    const a = await add("とり吉");
    await add("餃子食堂");
    await repo.restaurants.update(a.id, { priceRange: "1000-2000", favorite: true });
    for (const criteria of [{}, { nameQuery: "とり" }, { favoriteOnly: true }, { budgetMax: 500 }]) {
      expect(await repo.restaurants.countSearch(criteria)).toBe(
        (await repo.restaurants.search(criteria)).length,
      );
    }
  });

  it("nextExpiry は通常ピンと色のうち、いちばん早い期限を返す", async () => {
    const { repo, add } = await setup();
    const a = await add("A");
    expect(await repo.pins.nextExpiry()).toBeNull();
    const red = await repo.pins.createType({ name: "赤", color: "red", icon: "pin" });
    const week = resolvePinRelease("week", new Date());
    const tomorrow = resolvePinRelease("tomorrow", new Date());
    await repo.pins.setPins(a.id, [
      { pinId: NORMAL_PIN_ID, pinned: true, release: week },
      { pinId: red.id, pinned: true, release: tomorrow },
    ]);
    expect(await repo.pins.nextExpiry()).toBe(tomorrow.expiresAt);
  });
});
