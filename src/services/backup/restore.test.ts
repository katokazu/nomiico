import * as FileSystem from "expo-file-system/legacy";

import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { toPhoto } from "@/domain/photos";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";

import { validateBundle, type BackupBundle } from "./bundle";
import { NotEnoughSpaceError } from "./freeSpace";
import { buildBundle } from "./fullBackup";
import { recoverInterruptedRestore, restoreFullBackup } from "./restore";

const mockFiles = new Map<string, string>();
let mockFree = 1e12;
let mockFailWrites = 0;

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("crypto").randomUUID() }));
jest.mock("expo-image-manipulator", () => ({}));
jest.mock("expo-sharing", () => ({}));
jest.mock("expo-secure-store", () => ({}));
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///app/",
  EncodingType: { Base64: "base64", UTF8: "utf8" },
  makeDirectoryAsync: jest.fn(async () => {}),
  getFreeDiskStorageAsync: jest.fn(async () => mockFree),
  readAsStringAsync: jest.fn(async (uri: string) => {
    const value = mockFiles.get(uri);
    if (value === undefined) throw new Error("missing");
    return value;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, value: string) => {
    if (mockFailWrites > 0) {
      mockFailWrites -= 1;
      throw new Error("write failed");
    }
    mockFiles.set(uri, value);
  }),
  deleteAsync: jest.fn(async (uri: string) => void mockFiles.delete(uri)),
}));

const DIR = "file:///app/images/";

async function newRepo() {
  const db = createTestDb();
  await seedTestOwner(db);
  return createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
}

async function sample(): Promise<BackupBundle> {
  mockFiles.set(`${DIR}shop.jpg`, "AAAA");
  mockFiles.set(`${DIR}visit.jpg`, "BBBB");
  const repo = await newRepo();
  const shop = await repo.restaurants.create({
    name: "とり吉",
    sourceType: "manual",
    thumbnailUrl: `${DIR}shop.jpg`,
  });
  await repo.restaurants.create({ name: "餃子食堂", sourceType: "manual" });
  await repo.visits.addVisit({ restaurantId: shop.id, photoUri: `${DIR}visit.jpg` });
  const bundle = await buildBundle(
    await repo.restaurants.list({ includeArchived: true, includeVisited: true }),
    await repo.visits.listRecent(),
  );
  mockFiles.clear();
  return bundle;
}

beforeEach(() => {
  mockFiles.clear();
  mockFree = 1e12;
  mockFailWrites = 0;
});

describe("フルバックアップの検証 (SAFE02)", () => {
  const read = (bundle: unknown) => validateBundle(JSON.stringify(bundle));

  it("書き出したものは問題なしで読め、途中で切れたもの・新しい版・件数の合わないものは止める", async () => {
    const bundle = await sample();
    const result = read(bundle);
    expect(result).toMatchObject({
      ok: true,
      issues: { namelessRestaurants: 0, invalidVisits: 0, invalidDrafts: 0, brokenImages: 0 },
    });
    expect(validateBundle(JSON.stringify(bundle).slice(0, -20))).toEqual({
      ok: false,
      error: "broken",
    });
    expect(read({ ...bundle, version: 99 })).toEqual({ ok: false, error: "unsupported" });
    expect(read({ ...bundle, visits: [] })).toEqual({ ok: false, error: "inconsistent" });
    expect(
      read({
        ...bundle,
        counts: undefined,
        restaurants: [bundle.restaurants[0], bundle.restaurants[0]],
      }),
    ).toEqual({ ok: false, error: "inconsistent" });
  });

  it("読めない写真・日付・行だけを除いて数え、型の違う値は未設定として読む", async () => {
    const bundle = await sample();
    const [first, second] = bundle.restaurants;
    const result = read({
      ...bundle,
      counts: undefined,
      restaurants: [
        { ...first, memo: { a: 1 }, desireLevel: "x" },
        { ...second, name: " " },
      ],
      visits: [
        ...bundle.visits,
        { restaurantRef: "unknown", visitedAt: "2026-01-01" },
        { restaurantRef: first.ref, visitedAt: "いつか" },
      ],
      images: { ...bundle.images, [first.thumbnailImage ?? bundle.visits[0].photoImage!]: "***" },
    });
    expect(result).toMatchObject({
      ok: true,
      issues: { namelessRestaurants: 1, invalidVisits: 2, brokenImages: 1 },
    });
    if (result.ok) {
      expect(result.bundle.restaurants[0].memo).toBeUndefined();
      expect(result.bundle.restaurants[0].desireLevel).toBe(3);
    }
  });
});

describe("復元 (SAFE03)", () => {
  it("複数写真の順序と表示位置、愛称・絵文字、URLの名前、下書きの写真が往復で残る (工程3)", async () => {
    for (const name of ["one", "two", "d1", "d2"])
      mockFiles.set(`${DIR}${name}.jpg`, `${name}AA`.slice(0, 4));
    const source = await newRepo();
    const urls = ["https://example.com/menu", "https://tabelog.com/a"];
    const { id } = await source.restaurants.create({
      name: "正式な店名",
      sourceType: "manual",
      sourceUrl: urls[0],
    });
    await source.restaurants.update(id, {
      extraUrls: [urls[1]],
      urlLabels: { [urls[0]]: { name: "昼のメニュー", purpose: "menu" } },
      nickname: "角の店",
      emoji: "🍜",
      photos: [toPhoto(`${DIR}two.jpg`, 0.2, 0.9), toPhoto(`${DIR}one.jpg`)],
    });
    await source.drafts.create({
      memo: "下書き",
      imageUri: `${DIR}d1.jpg`,
      form: { version: 1, photos: [toPhoto(`${DIR}d2.jpg`, 0, 1)] },
    });
    const bundle = await buildBundle(
      await source.restaurants.list({ includeVisited: true }),
      [],
      await source.drafts.list(),
    );
    const read = validateBundle(JSON.stringify(bundle));
    if (!read.ok) throw new Error("unreadable");
    mockFiles.clear();
    const repo = await newRepo();
    await restoreFullBackup(read.bundle, repo);
    const [shop] = await repo.restaurants.list({ includeVisited: true });
    expect(shop).toMatchObject({
      name: "正式な店名",
      nickname: "角の店",
      emoji: "🍜",
      urlLabels: { [urls[0]]: { name: "昼のメニュー", purpose: "menu" } },
      photos: [
        { focusX: 0.2, focusY: 0.9 },
        { focusX: 0.5, focusY: 0.5 },
      ],
    });
    expect(shop.thumbnailUrl).toBe(shop.photos![0].uri);
    expect(shop.photos!.map(({ uri }) => mockFiles.get(uri))).toEqual(["twoA", "oneA"]);
    const [draft] = await repo.drafts.list();
    expect(draft.form?.photos).toMatchObject([{ focusX: 0, focusY: 1 }]);
    expect(mockFiles.get(draft.imageUri!)).toBe("d1AA");
    expect(mockFiles.get(draft.form!.photos![0].uri)).toBe("d2AA");
  });

  it("予定と実績が一致し、写真は新しい名前で書かれ、続けて入れても増えない", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    const preview = await repo.imports.previewFullBackup(bundle);
    expect(preview).toMatchObject({
      restaurants: { total: 2, toCreate: 2, duplicate: 0, inTrash: 0 },
      visits: { total: 1, toCreate: 1 },
      images: { missing: 0 },
    });
    expect(await repo.restaurants.list({ includeVisited: true })).toEqual([]);

    const result = await restoreFullBackup(bundle, repo);
    expect(result).toMatchObject({ created: 2, skipped: 0, failed: 0 });
    expect(mockFiles.size).toBe(2);
    for (const uri of mockFiles.keys()) {
      expect(uri).toMatch(/^file:\/\/\/app\/images\/[0-9a-f-]{36}\.jpg$/);
    }
    expect((await repo.settings.getPreferences()).restoreInProgress).toBeUndefined();

    const again = await restoreFullBackup(bundle, repo);
    expect(again).toMatchObject({ created: 0, skipped: 2 });
    expect(mockFiles.size).toBe(2);
  });

  it("バックアップ内の画像の名前にパスが入っていても、画像フォルダの外へ書かない", async () => {
    const bundle = await sample();
    bundle.restaurants[0].thumbnailImage = "../../databases/nomiico";
    bundle.images["../../databases/nomiico"] = "AAAA";
    await restoreFullBackup(bundle, await newRepo());
    for (const uri of mockFiles.keys()) expect(uri).toMatch(/^file:\/\/\/app\/images\/[^/]+$/);
  });

  it("ゴミ箱にある店は別に数え、勝手に戻しも増やしもしない", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    const shop = await repo.restaurants.create({ name: "とり吉", sourceType: "manual" });
    await repo.trash.trashRestaurants([shop.id]);
    const result = await restoreFullBackup(bundle, repo);
    expect(result).toMatchObject({ created: 1, skipped: 0, inTrash: 1 });
    expect(result.preview.restaurants).toMatchObject({ toCreate: 1, inTrash: 1 });
    expect((await repo.trash.list()).restaurants).toHaveLength(1);
  });

  it("容量が足りなければ何も書かずに止める", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    mockFree = 1024;
    await expect(restoreFullBackup(bundle, repo)).rejects.toBeInstanceOf(NotEnoughSpaceError);
    expect(mockFiles.size).toBe(0);
    expect(await repo.restaurants.list({ includeVisited: true })).toEqual([]);
  });

  it("1枚だけ書けなければ、欠損として数えて続ける", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    mockFailWrites = 1;
    const result = await restoreFullBackup(bundle, repo);
    expect(result).toMatchObject({ created: 2, missingImages: 1 });
    expect(mockFiles.size).toBe(1);
  });

  it("DBへの書き込みに失敗したら、書いた写真も消えて元のまま。やり直すと成功する", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    const broken = {
      ...repo,
      imports: Object.assign(Object.create(repo.imports), {
        importFullBackup: () => Promise.reject(new Error("db")),
      }),
    };
    await expect(restoreFullBackup(bundle, broken)).rejects.toThrow("db");
    expect(mockFiles.size).toBe(0);
    expect((await restoreFullBackup(bundle, repo)).created).toBe(2);
  });

  it("途中で終わった復元は、次の起動で使われなかった写真だけを片付ける", async () => {
    const bundle = await sample();
    const repo = await newRepo();
    await restoreFullBackup(bundle, repo);
    const used = [...mockFiles.keys()].map((uri) => uri.split("/").pop()!);
    mockFiles.set(`${DIR}half.jpg`, "CCCC");
    mockFiles.set(`${DIR}unrelated.jpg`, "DDDD");
    await repo.settings.setPreference("restoreInProgress", {
      startedAt: "2026-01-01T00:00:00.000Z",
      files: [...used, "half.jpg"],
    });
    expect(await recoverInterruptedRestore(repo)).toBe(true);
    expect(mockFiles.has(`${DIR}half.jpg`)).toBe(false);
    expect(mockFiles.has(`${DIR}unrelated.jpg`)).toBe(true);
    expect(mockFiles.size).toBe(3);
    expect(await recoverInterruptedRestore(repo)).toBe(false);
    expect(FileSystem.deleteAsync).toHaveBeenCalled();
  });
});

describe("設定と決めた履歴の往復 (工程5)", () => {
  const named = ({ id, name }: { id: string; name: string }) => ({ id, name });

  async function source() {
    const repo = await newRepo();
    const quiet = await repo.tags.createTag("静か", "situation", "moon", "#112233");
    const gone = await repo.tags.createTag("消す", "custom");
    const red = await repo.pins.createType({ name: "赤", color: "red", icon: "pin" });
    const shop = await repo.restaurants.create({ name: "とり吉", sourceType: "manual" });
    const kyoto = await repo.lists.createList("京都", "train", "#445566");
    await repo.lists.addRestaurantsToList(kyoto.id, [shop.id]);
    await repo.lists.createList("空のリスト");
    await repo.lists.createList("条件", undefined, undefined, {
      tagIds: [quiet.id],
      pinIds: [red.id, "normal"],
      savedDaysMin: 30,
    });
    await repo.lists.createList("壊れた条件", undefined, undefined, { excludeTagIds: [gone.id] });
    await repo.tags.deleteTag(gone.id);
    await repo.savedSearches.addFavorite("金曜", { tagIds: [quiet.id], nameQuery: "とり" });
    await repo.savedSearches.addDecisionFavorite("決定用", { hallOfFame: true });
    await repo.settings.setPreference("shortcuts", [
      { id: "s1", version: 1, name: "赤", criteria: { pinIds: [red.id] }, target: "list" },
    ]);
    await repo.settings.setPreference("formTemplates", [
      { id: "t1", name: "昼", preset: { tags: [named(quiet)], lists: [named(kyoto)], memo: "ランチ" } },
    ]);
    await repo.settings.setPreference("viewMode", "photo" as never);
    await repo.settings.setPreference("handoffActive", true);
    const session = await repo.decisions.startSession(
      "gacha",
      { tagIds: [quiet.id] },
      { draw: { count: 3, method: "uniform" }, restaurantIds: [shop.id] },
    );
    const decided = await repo.decisions.startSession("gacha", { pinIds: [red.id] });
    await repo.decisions.cancel(session.id);
    await repo.decisions.complete(decided.id, shop.id);
    await repo.visits.recordDecidedVisit(decided.id);
    const bundle = await buildBundle(
      await repo.restaurants.list({ includeVisited: true, ignoreActiveList: true }),
      await repo.visits.listRecent(),
      [],
      {
        pinTypes: await repo.pins.listTypes(),
        decisions: await repo.setup.exportDecisions(),
        setup: await repo.setup.exportSetup(),
      },
    );
    const checked = validateBundle(JSON.stringify(bundle));
    if (!checked.ok) throw new Error("invalid");
    return { repo, bundle: checked.bundle, raw: bundle, ids: { quiet: quiet.id, red: red.id } };
  }

  it("空の端末に戻すと、条件の参照が新しいIDへ付け替わり、履歴と記録もつながる", async () => {
    const { bundle, raw, ids } = await source();
    // 検証を通しても、書き出した内容が欠けない。
    expect(bundle.setup).toEqual(JSON.parse(JSON.stringify(raw.setup)));
    expect(bundle.decisions).toEqual(JSON.parse(JSON.stringify(raw.decisions)));
    expect(JSON.stringify(bundle)).not.toContain("handoffActive");

    const repo = await newRepo();
    const result = await restoreFullBackup(bundle, repo);
    expect(result).toMatchObject({ created: 1, decisions: 1 });
    expect(result.preview.decisions).toEqual({ total: 1, toCreate: 1 });

    const quiet = (await repo.tags.listTags()).find(({ name }) => name === "静か")!;
    const [red] = await repo.pins.listTypes();
    expect(quiet).toMatchObject({ category: "situation", icon: "moon", color: "#112233" });
    expect(quiet.id).not.toBe(ids.quiet);
    const lists = await repo.lists.listLists();
    expect(lists.find(({ name }) => name === "京都")).toMatchObject({ icon: "train", color: "#445566" });
    expect(lists.map(({ name }) => name).sort()).toEqual(
      ["京都", "壊れた条件", "条件", "空のリスト"].sort(),
    );
    expect(lists.find(({ name }) => name === "条件")?.smart?.criteria).toEqual({
      tagIds: [quiet.id],
      pinIds: [red.id, "normal"].sort(),
      savedDaysMin: 30,
    });
    // 参照先が分からない条件は、広げずに0件のまま残す。
    const counts = await repo.lists.listListsWithCounts();
    expect(counts.find(({ name }) => name === "壊れた条件")?.restaurantCount).toBe(0);
    expect((await repo.savedSearches.listFavorites())[0]).toMatchObject({
      name: "金曜",
      criteria: { tagIds: [quiet.id], nameQuery: "とり" },
    });
    expect((await repo.savedSearches.listDecisionFavorites())[0].criteria).toEqual({
      hallOfFame: true,
    });
    const preferences = await repo.settings.getPreferences();
    expect(preferences.shortcuts?.[0].criteria).toEqual({ pinIds: [red.id] });
    expect(preferences.formTemplates?.[0].preset).toMatchObject({
      tags: [{ id: quiet.id, name: "静か" }],
      lists: [{ id: lists.find(({ name }) => name === "京都")!.id, name: "京都" }],
    });
    const [entry] = await repo.decisions.listHistory({ limit: 10 });
    expect(entry).toMatchObject({ status: "completed", restaurant: { name: "とり吉" } });
    expect(entry.filters).toEqual({ pinIds: [red.id] });
    expect(entry.visitId).toBeDefined();
    expect((await repo.restaurants.list({ includeVisited: true }))[0].visitCount).toBe(1);
  });

  it("続けて戻しても増えず、端末側の設定を上書きしない", async () => {
    const { bundle } = await source();
    const repo = await newRepo();
    await repo.settings.setPreference("shortcuts", [
      { id: "mine", version: 1, name: "自分の", criteria: {}, target: "list" },
    ]);
    await repo.lists.createList("条件");
    await restoreFullBackup(bundle, repo);
    const before = await repo.settings.getPreferences();
    expect(before.shortcuts?.map(({ name }) => name)).toEqual(["自分の", "赤"]);
    expect((await repo.lists.listLists()).find(({ name }) => name === "条件")?.smart).toBeUndefined();
    const again = await restoreFullBackup(bundle, repo);
    expect(again).toMatchObject({ created: 0, skipped: 1 });
    expect(again.addedSettings).toBeUndefined();
    expect(await repo.settings.getPreferences()).toEqual(before);
    expect(await repo.decisions.listHistory({ limit: 10 })).toHaveLength(1);
  });

  it("端末に同じ名前のスマートリストがあれば、店の所属は別の名前で残す", async () => {
    const { bundle } = await source();
    const repo = await newRepo();
    await repo.lists.createList("京都", undefined, undefined, { favoriteOnly: true });
    await restoreFullBackup(bundle, repo);
    const [shop] = await repo.restaurants.list({ includeVisited: true });
    expect(shop.lists.map(({ name }) => name)).toEqual(["京都（復元）"]);
  });

  it("取り込みを取り消すと戻した履歴も消え、そのあとの決定は残る", async () => {
    const { bundle } = await source();
    const repo = await newRepo();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const { batchId } = await restoreFullBackup(bundle, repo);
    const [shop] = await repo.restaurants.list({ includeVisited: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const session = await repo.decisions.startSession("gacha", {});
    await repo.decisions.complete(session.id, shop.id);
    await repo.imports.undoBatch(batchId);
    const history = await repo.decisions.listHistory({ limit: 10 });
    expect(history).toHaveLength(1);
    expect(history[0].restaurant).toBeUndefined();
  });

  it("壊れた設定は読める分だけを戻し、店の復元は止めない", async () => {
    const { raw } = await source();
    const checked = validateBundle(
      JSON.stringify({
        ...raw,
        decisions: [{ ref: 1 }, null],
        setup: {
          labels: 5,
          lists: [null, { id: "x" }],
          smartLists: [{ name: "a" }],
          favorites: [{ scope: "search", name: "x", criteria: { unknown: 1 } }],
          preferences: {
            shortcuts: [{ id: "a", version: 1, name: "x", criteria: { tagIds: "abc" } }],
            formLayout: [{ id: "name", mode: "???" }],
            formTemplates: "x",
            lastGacha: { filter: { tagIds: [1] } },
          },
        },
      }),
    );
    if (!checked.ok) throw new Error("invalid");
    expect(checked.bundle.setup?.preferences).toEqual({});
    const repo = await newRepo();
    expect(await restoreFullBackup(checked.bundle, repo)).toMatchObject({ created: 1 });
  });
});
