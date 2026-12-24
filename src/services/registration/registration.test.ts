import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import { toPhoto } from "@/domain/photos";
import { planAppend, isEmptyAppend } from "@/domain/appendPlan";
import {
  draftInputFromForm,
  emptyFormValues,
  formValuesFromDraft,
  formValuesFromRestaurant,
  isFormDirty,
} from "@/domain/restaurantForm";

import {
  appendToRestaurant,
  findDuplicateCandidates,
  moveAutoAddedList,
  moveToDraft,
  RestaurantConflictError,
  saveRestaurantForm,
  undoRegistration,
} from "./registration";
import { appendToDraft, intakeShare } from "./shareIntake";

jest.mock("@/data/sqlite", () => ({}));

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  return createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
}

const labelsOf = async (repo: Awaited<ReturnType<typeof setup>>) => ({
  genres: await repo.genres.listGenres(),
  areas: await repo.areas.listAreas(),
  tags: await repo.tags.listTags(),
  lists: await repo.lists.listLists(),
});

describe("下書きからの登録 (D3)", () => {
  it("メモ・画像・URL・入力途中の項目を引き継ぎ、登録日は初回保存日、下書きは消える", async () => {
    const repo = await setup();
    const tag = await repo.tags.createTag("個室", "custom");
    const gone = await repo.genres.createGenre("消える");
    const list = await repo.lists.createList("京都旅行");
    await repo.lists.setActiveListId(list.id);
    const draft = await repo.drafts.create({
      memo: "田中さん",
      imageUri: "file:///x/a.jpg",
      urls: ["https://a.example/1", "https://b.example/2"],
      listId: list.id,
      form: {
        version: 1,
        name: "とり吉",
        phone: "03-1234-5678",
        tags: [{ id: tag.id, name: "個室" }],
        genres: [{ id: gone.id, name: "消える" }],
      },
    });
    await repo.genres.deleteGenre(gone.id);

    const { values, missingLabels } = formValuesFromDraft(draft, await labelsOf(repo), list.id);
    expect(missingLabels).toEqual(["消える"]);
    expect(values).toMatchObject({ name: "とり吉", listIds: [list.id], genreIds: [] });
    const saved = await saveRestaurantForm(repo, { values, listIds: values.listIds!, draft });
    expect(saved).toMatchObject({
      name: "とり吉",
      phone: "03-1234-5678",
      memo: "田中さん",
      thumbnailUrl: "file:///x/a.jpg",
      sourceUrl: "https://a.example/1",
      extraUrls: ["https://b.example/2"],
      createdAt: draft.createdAt,
      tags: [{ id: tag.id }],
      lists: [{ id: list.id }],
    });
    expect(await repo.drafts.count()).toBe(0);
    expect((await repo.settings.getPreferences()).recentTagIds).toEqual([tag.id]);
  });

  it("別のリストを選んでいるとき・リストが消えているときは勝手に入れない", async () => {
    const repo = await setup();
    const kyoto = await repo.lists.createList("京都");
    const work = await repo.lists.createList("会社");
    const draft = await repo.drafts.create({ memo: "x", listId: kyoto.id });
    const labels = await labelsOf(repo);
    expect(formValuesFromDraft(draft, labels, work.id).values.listIds).toEqual([]);
    await repo.lists.deleteList(kyoto.id);
    const reloaded = (await repo.drafts.findById(draft.id))!;
    expect(formValuesFromDraft(reloaded, await labelsOf(repo), null)).toMatchObject({
      values: { listIds: [] },
      missingLabels: ["保存時のリスト"],
    });
  });

  it("入力エラー・関連付けの失敗では店を作らず下書きを残し、二重確定でも店は1件", async () => {
    const repo = await setup();
    const draft = await repo.drafts.create({ memo: "x" });
    await expect(saveRestaurantForm(repo, { values: emptyFormValues(), draft })).rejects.toThrow("店名");
    await expectConstraintError(
      saveRestaurantForm(repo, { values: emptyFormValues({ name: "A", tagIds: ["存在しない"] }), draft }),
    );
    expect(await repo.drafts.count()).toBe(1);
    expect(await repo.restaurants.list({})).toEqual([]);

    const params = { values: emptyFormValues({ name: "A" }), draft };
    const results = await Promise.allSettled([
      saveRestaurantForm(repo, params),
      saveRestaurantForm(repo, params),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await repo.restaurants.list({})).toHaveLength(1);
    expect(await repo.drafts.count()).toBe(0);
  });
});

describe("保存の取り消しと移動 (A4・A10・D5)", () => {
  it("直後なら店を消して下書きを戻し、編集・訪問・ピン留めの後では消さない", async () => {
    const repo = await setup();
    const draft = await repo.drafts.create({ memo: "x" });
    const restaurant = await saveRestaurantForm(repo, { values: emptyFormValues({ name: "A" }), draft });
    expect(await undoRegistration(repo, { restaurant, draft })).toBe(true);
    expect(await repo.drafts.findById(draft.id)).toEqual(draft);
    expect(await repo.restaurants.list({})).toEqual([]);

    const visited = await saveRestaurantForm(repo, { values: emptyFormValues({ name: "B" }) });
    await repo.visits.addVisit({ restaurantId: visited.id });
    expect(await undoRegistration(repo, { restaurant: visited })).toBe(false);
    const pinned = await saveRestaurantForm(repo, { values: emptyFormValues({ name: "C" }) });
    await repo.pins.setPins(pinned.id, [{ pinId: "normal", pinned: true }]);
    expect(await undoRegistration(repo, { restaurant: pinned })).toBe(false);
    expect(await moveToDraft(repo, { restaurant: pinned }, { memo: "x" })).toBeNull();
    expect(await repo.restaurants.list({ includeVisited: true })).toHaveLength(2);
  });

  it("今回の自動追加分だけを移し、以前の所属は残す", async () => {
    const repo = await setup();
    const [a, b, c] = await Promise.all(["A", "B", "C"].map((name) => repo.lists.createList(name)));
    const shop = await saveRestaurantForm(repo, {
      values: emptyFormValues({ name: "店" }),
      listIds: [a.id, b.id],
    });
    const ids = (r: { lists: { id: string }[] }) => r.lists.map((list) => list.id).sort();
    expect(ids(await moveAutoAddedList(repo, shop.id, b.id, c.id))).toEqual([a.id, c.id].sort());
    expect(ids(await moveAutoAddedList(repo, shop.id, c.id, a.id))).toEqual([a.id]);
    expect(ids(await moveAutoAddedList(repo, shop.id, null, null))).toEqual([a.id]);
  });
});

describe("重複候補と追記 (A2・D7)", () => {
  it("URL一致、同じ住所の同名店、その他の同名店の順に出し、自動ではまとめない", async () => {
    const repo = await setup();
    const add = (name: string, address: string, url = "") =>
      saveRestaurantForm(repo, { values: emptyFormValues({ name, address, urls: [url] }) });
    const other = await add("とり吉", "大阪府大阪市北区梅田1-1");
    const near = await add("トリ吉", "〒160-0023 東京都新宿区西新宿1丁目2番3号");
    const byUrl = await add("別名", "", "https://tabelog.com/x/");
    const found = await findDuplicateCandidates(repo, {
      name: "とり 吉",
      address: "東京都新宿区西新宿1-2-3",
      urls: ["http://tabelog.com/x?utm_source=line"],
    });
    expect(found.map((item) => [item.restaurant.id, item.reason, item.sameAddress])).toEqual([
      [byUrl.id, "url", false],
      [near.id, "name", true],
      [other.id, "name", false],
    ]);
  });

  it("URLは差分だけ、メモは末尾へ足し、写真の競合と送らない項目は本人の選択に従う", async () => {
    const repo = await setup();
    const target = await saveRestaurantForm(repo, {
      values: emptyFormValues({
        name: "とり吉",
        urls: ["https://a.example/1"],
        memo: "最初",
        photos: [toPhoto("file:///x/old.jpg")],
        personalRating: 4,
      }),
    });
    const draft = await repo.drafts.create({
      memo: "追加",
      urls: ["https://a.example/1?utm_source=x", "https://b.example/2"],
      imageUri: "file:///x/new.jpg",
      form: { version: 1, name: "鳥吉", personalRating: 2, address: "東京都新宿区1" },
    });
    const { values } = formValuesFromDraft(draft, await labelsOf(repo), null);
    const plan = planAppend(target, values);
    expect(plan).toMatchObject({
      newUrls: ["https://b.example/2"],
      memo: "最初\n---\n追加",
      address: "東京都新宿区1",
      image: "conflict",
      unsent: ["店名「鳥吉」", "個人的評価"],
    });
    const kept = await appendToRestaurant(repo, { target, plan, draft, keepDraft: true });
    expect(kept).toMatchObject({
      name: "とり吉",
      personalRating: 4,
      thumbnailUrl: "file:///x/old.jpg",
      sourceUrl: "https://a.example/1",
      extraUrls: ["https://b.example/2"],
      createdAt: target.createdAt,
    });
    expect(await repo.drafts.count()).toBe(1);

    // 確認後に店が変わっていれば止め、下書きも残す。
    await expect(appendToRestaurant(repo, { target, plan, draft })).rejects.toBeInstanceOf(RestaurantConflictError);
    expect(await repo.drafts.count()).toBe(1);

    const again = planAppend(kept, values);
    expect(again).toMatchObject({ newUrls: [], memo: undefined, address: undefined, image: "none" });
    await repo.drafts.update(draft.id, { imageUri: "file:///x/third.jpg" });
    const next = (await repo.drafts.findById(draft.id))!;
    const third = planAppend(kept, formValuesFromDraft(next, await labelsOf(repo), null).values);
    expect(third.image).toBe("conflict");
    const replaced = await appendToRestaurant(repo, { target: kept, plan: third, replaceImage: true, draft: next });
    expect(replaced.photos?.map(({ uri }) => uri)).toEqual([
      "file:///x/third.jpg",
      "file:///x/old.jpg",
      "file:///x/new.jpg",
    ]);
    expect(await repo.drafts.count()).toBe(0);
    expect(isEmptyAppend(planAppend(replaced, emptyFormValues()))).toBe(true);
  });
});

describe("共有受信 (D5)", () => {
  const TABELOG = "とり吉\n03-1234-5678\n東京都新宿区西新宿1-2-3\nhttps://tabelog.com/tokyo/1/";

  it("店名と住所・電話が揃えば店舗、それ以外は下書きに1件だけ保存する", async () => {
    const repo = await setup();
    const shop = await intakeShare(repo, { text: TABELOG });
    expect(shop).toMatchObject({
      kind: "restaurant",
      restaurant: { name: "とり吉", phone: "03-1234-5678", sourceUrl: "https://tabelog.com/tokyo/1/" },
    });
    const cases = [
      { text: "https://www.instagram.com/p/1" },
      { text: "今日行ったお店最高だった！\nhttps://www.instagram.com/p/2" },
      { text: "田中さんが言っていた店" },
      { imageUri: "file:///x/a.jpg", files: [{ fileName: "a.jpg", size: 1 }] },
      { text: "メモ", imageUri: "file:///x/b.jpg", files: [{ fileName: "b.jpg", size: 1 }] },
    ];
    for (const share of cases) expect((await intakeShare(repo, share)).kind).toBe("draft");
    expect(await repo.drafts.count()).toBe(cases.length);
    expect(await repo.restaurants.list({})).toHaveLength(1);
    const memos = (await repo.drafts.list()).map((draft) => [draft.memo, draft.urls]);
    expect(memos).toContainEqual(["今日行ったお店最高だった！", ["https://www.instagram.com/p/2"]]);
    expect(memos).toContainEqual([undefined, ["https://www.instagram.com/p/1"]]);
    for (const share of [{ text: " \n" }, {}, { webUrl: "content://x" }]) {
      expect(await intakeShare(repo, share)).toEqual({ kind: "empty" });
    }
  });

  it("同じ共有の再配信では増やさず、時間が経つか作ったものを消した後は新しく保存する", async () => {
    const repo = await setup();
    const share = { text: "田中さんの店" };
    const now = new Date("2026-01-01T00:00:00Z");
    const first = await intakeShare(repo, share, now);
    const again = await intakeShare(repo, share, new Date("2026-01-01T00:01:00Z"));
    expect(again).toEqual(first);
    expect(await repo.drafts.count()).toBe(1);
    await intakeShare(repo, share, new Date("2026-01-01T01:00:00Z"));
    expect(await repo.drafts.count()).toBe(2);
    for (const draft of await repo.drafts.list()) await repo.drafts.delete(draft.id);
    await intakeShare(repo, share, new Date("2026-01-01T01:01:00Z"));
    expect(await repo.drafts.count()).toBe(1);
  });

  it("既存の店・下書きと同じURLなら増やさず、新しい情報だけを追記候補にする", async () => {
    const repo = await setup();
    await intakeShare(repo, { text: TABELOG });
    const same = await intakeShare(repo, { text: `${TABELOG}?utm_source=line` });
    expect(same).toMatchObject({ kind: "existingRestaurant", extra: undefined });
    const extra = await intakeShare(repo, { text: "ここの焼鳥がよい https://tabelog.com/tokyo/1/" });
    expect(extra).toMatchObject({ kind: "existingRestaurant", extra: { memo: expect.stringContaining("焼鳥") } });

    await intakeShare(repo, { text: "https://insta.example/p/1" });
    expect(await intakeShare(repo, { webUrl: "https://insta.example/p/1/" })).toMatchObject({
      kind: "existingDraft",
      extra: undefined,
    });
    const more = await intakeShare(repo, { text: "渋谷らしい\nhttps://insta.example/p/1" });
    if (more.kind !== "existingDraft") throw new Error(more.kind);
    const { draft } = await appendToDraft(repo, more.draft, more.extra!);
    expect(draft).toMatchObject({ memo: "渋谷らしい", urls: ["https://insta.example/p/1"] });
    expect(await repo.drafts.count()).toBe(1);
    expect(await repo.restaurants.list({})).toHaveLength(1);
  });

  it("いまのリストに入れ、下書きには候補として残す", async () => {
    const repo = await setup();
    const list = await repo.lists.createList("京都");
    await repo.lists.setActiveListId(list.id);
    expect(await intakeShare(repo, { text: TABELOG })).toMatchObject({ restaurant: { lists: [{ id: list.id }] } });
    expect(await intakeShare(repo, { text: "メモ" })).toMatchObject({ draft: { listName: "京都" } });
  });
});

describe("フォームの値", () => {
  it("途中保存は初期値を残さず、URLにならない入力はメモに残し、往復で値が変わらない (D8)", async () => {
    const repo = await setup();
    const genre = await repo.genres.createGenre("焼鳥");
    const labels = await labelsOf(repo);
    const values = emptyFormValues({
      name: "とり吉",
      urls: ["https://a.example/1", "URLではない", ""],
      genreIds: [genre.id],
      favorite: true,
      listIds: [],
    });
    const input = draftInputFromForm(values, labels);
    expect(input).toMatchObject({ memo: "URLではない", urls: ["https://a.example/1"] });
    const draft = await repo.drafts.create(input);
    const restored = formValuesFromDraft(draft, labels, null).values;
    expect(restored).toMatchObject({ name: "とり吉", genreIds: [genre.id], favorite: true, desireLevel: 3 });
    expect(draftInputFromForm(emptyFormValues(), labels).form).toBeUndefined();
  });

  it("空のURL欄や選んだ順では変更ありとみなさない (A5)", async () => {
    const repo = await setup();
    const shop = await saveRestaurantForm(repo, { values: emptyFormValues({ name: "A" }) });
    const initial = formValuesFromRestaurant(shop);
    expect(isFormDirty(initial, { ...initial, urls: ["", " "] })).toBe(false);
    expect(isFormDirty({ ...initial, tagIds: ["a", "b"] }, { ...initial, tagIds: ["b", "a"] })).toBe(false);
    expect(isFormDirty(initial, { ...initial, memo: "x" })).toBe(true);
  });
});
