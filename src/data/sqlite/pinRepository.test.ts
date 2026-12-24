import { NORMAL_PIN_ID, resolvePinRelease } from "@/domain/pins";
import { validateBundle, serializeBundle } from "@/services/backup/bundle";
import { buildBundle } from "@/services/backup/fullBackup";
import { buildRestaurantsCsv } from "@/services/csv/exportCsv";

import { createLocalSqliteRepository } from "./localRepository";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

const owner = async () => TEST_OWNER_ID;

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, owner);
  const add = (name: string) => repo.restaurants.create({ name, sourceType: "manual" });
  return { db, repo, add };
}

async function withColors() {
  const base = await setup();
  const red = await base.repo.pins.createType({ name: "今週行く", color: "red", icon: "pin" });
  const green = await base.repo.pins.createType({ name: "デート", color: "green", icon: "heart" });
  return { ...base, red, green };
}

const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate"], now: new Date(2026, 11, 24, 18) });
});
afterEach(() => jest.useRealTimers());

describe("カラーピン (PIN01〜PIN04)", () => {
  it("通常ピンの付いた旧DBを開いても通常ピンは残り、色は付かない", async () => {
    const { db, sqlite, upgrade } = createOldTestDb(18);
    sqlite.exec(`INSERT INTO app_user (id, created_at) VALUES ('${TEST_OWNER_ID}', '2026-01-01');
      INSERT INTO restaurants (id, owner_id, name, source_type, pinned_at, created_at, updated_at)
      VALUES ('r1', '${TEST_OWNER_ID}', 'とり吉', 'manual', '2026-07-01T00:00:00.000Z', '2026-01-01', '2026-01-01');`);
    upgrade();
    const repo = createLocalSqliteRepository(db, owner);
    expect(await repo.restaurants.findById("r1")).toMatchObject({
      pinnedAt: "2026-07-01T00:00:00.000Z",
      pinRelease: undefined,
      pins: [],
    });
    expect(await repo.restaurants.countPinned()).toEqual({ all: 1, byPinId: { normal: 1 } });
  });

  it("1店に複数付けても1行で数え、種類ごとに絞れ、期限が来た色だけが消える", async () => {
    const { repo, add, red, green } = await withColors();
    const a = await add("A");
    const b = await add("B");
    await repo.pins.setPins(a.id, [
      { pinId: NORMAL_PIN_ID, pinned: true },
      { pinId: red.id, pinned: true, release: resolvePinRelease("tomorrow", new Date()) },
      { pinId: green.id, pinned: true },
    ]);
    jest.advanceTimersByTime(1000);
    await repo.pins.setPins(b.id, [{ pinId: green.id, pinned: true }]);
    const updatedAt = (await repo.restaurants.findById(a.id))?.updatedAt;
    expect(updatedAt).toBe(a.updatedAt);
    expect(await repo.restaurants.countPinned()).toEqual({
      all: 2,
      byPinId: { normal: 1, [red.id]: 1, [green.id]: 2 },
    });
    const names = async (ids?: string[]) =>
      (await repo.restaurants.listPinned(ids)).map((r) => r.name);
    expect(await names()).toEqual(["B", "A"]);
    expect(await names([red.id])).toEqual(["A"]);
    expect(await names([NORMAL_PIN_ID, green.id])).toEqual(["B", "A"]);

    jest.setSystemTime(new Date(2026, 11, 25));
    expect(await names([red.id])).toEqual([]);
    expect((await repo.restaurants.findById(a.id))?.pins?.map((p) => p.type.name)).toEqual([
      "デート",
    ]);
    expect(await repo.restaurants.search({ pinIds: [red.id] })).toEqual([]);
    expect(await repo.restaurants.countCandidates({ pinIds: [green.id] })).toBe(2);
    // 期限の切れたピンを付け直すと、新しい日時の手動ピンになる。
    await repo.pins.setPins(a.id, [{ pinId: red.id, pinned: true }]);
    expect(await names([red.id])).toEqual(["A"]);
  });

  it("訪問で外れるのは「訪問したら」だけ。直後の取り消しで戻り、本人が変えたあとは戻さない", async () => {
    const { repo, add, red, green } = await withColors();
    const a = await add("A");
    await repo.pins.setPins(a.id, [
      { pinId: NORMAL_PIN_ID, pinned: true, release: { kind: "visit" } },
      { pinId: red.id, pinned: true, release: { kind: "visit" } },
      { pinId: green.id, pinned: true },
    ]);
    const before = (await repo.restaurants.findById(a.id))!;
    const pinned = async () => {
      const shop = (await repo.restaurants.findById(a.id))!;
      return [shop.pinnedAt ? "normal" : null, ...shop.pins!.map((p) => p.type.name)];
    };

    // 付けた日より前の記録・訪問済みの切り替え・記録の編集では外れない。
    const old = await repo.visits.addVisit({ restaurantId: a.id, visitedAt: noon(2026, 12, 20) });
    await repo.restaurants.update(a.id, { visited: true });
    await repo.visits.updateVisit(old.id, { visitedAt: noon(2026, 12, 24) });
    expect(await pinned()).toEqual(["normal", "今週行く", "デート"]);

    const visit = await repo.visits.addVisit({
      restaurantId: a.id,
      visitedAt: noon(2026, 12, 24),
    });
    expect(await pinned()).toEqual([null, "デート"]);
    await repo.visits.undoRecordedVisit(visit.id, before);
    expect(await pinned()).toEqual(["normal", "今週行く", "デート"]);
    expect((await repo.restaurants.findById(a.id))?.pinRelease).toEqual({ kind: "visit" });

    const again = await repo.visits.addVisit({ restaurantId: a.id });
    jest.advanceTimersByTime(1000);
    await repo.pins.setPins(a.id, [{ pinId: green.id, pinned: false }]);
    await repo.visits.undoRecordedVisit(again.id, before);
    expect(await pinned()).toEqual([null]);
  });

  it("種類を消しても店・通常ピン・ほかの色は残り、同じ名前は作れない", async () => {
    const { repo, add, red, green } = await withColors();
    const a = await add("A");
    await repo.pins.setPins(
      a.id,
      [NORMAL_PIN_ID, red.id, green.id].map((pinId) => ({ pinId, pinned: true })),
    );
    expect(await repo.pins.countUsage(red.id)).toBe(1);
    await repo.pins.deleteType(red.id);
    const shop = await repo.restaurants.findById(a.id);
    expect(shop?.pinnedAt).toBeDefined();
    expect(shop?.pins?.map((p) => p.type.id)).toEqual([green.id]);
    await expect(repo.pins.setPins(a.id, [{ pinId: red.id, pinned: true }])).rejects.toThrow();
  });

  it("統合では両方のピンを残し、同じ種類は新しく付けた方の期限を使う", async () => {
    const { repo, add, red, green } = await withColors();
    const keep = await add("A");
    const drop = await add("A2");
    await repo.pins.setPins(keep.id, [{ pinId: red.id, pinned: true }]);
    jest.advanceTimersByTime(1000);
    await repo.pins.setPins(drop.id, [
      { pinId: red.id, pinned: true, release: { kind: "visit" } },
      { pinId: green.id, pinned: true },
      { pinId: NORMAL_PIN_ID, pinned: true },
    ]);
    await repo.transaction(() => repo.merges.absorb(keep.id, drop.id, 0));
    const merged = await repo.restaurants.findById(keep.id);
    expect(merged?.pins?.map((p) => [p.type.name, p.release.kind])).toEqual([
      ["今週行く", "visit"],
      ["デート", "manual"],
    ]);
    expect(merged?.pinnedAt).toBeDefined();
  });

  it("CSVとフルバックアップで期限と種類が往復し、復元した訪問ではピンが外れない", async () => {
    const { repo, add, red, green } = await withColors();
    const a = await add("A");
    await repo.visits.addVisit({ restaurantId: a.id });
    const release = resolvePinRelease("month", new Date());
    await repo.pins.setPins(a.id, [
      { pinId: NORMAL_PIN_ID, pinned: true, release },
      { pinId: red.id, pinned: true, release: { kind: "visit" } },
    ]);
    const source = (await repo.restaurants.findById(a.id))!;
    const expected = {
      pinnedAt: source.pinnedAt,
      pinRelease: release,
      pins: [{ pinnedAt: source.pins![0].pinnedAt, release: { kind: "visit" } }],
    };

    const fromCsv = (await setup()).repo;
    await fromCsv.imports.importBackup(
      await fromCsv.imports.parseCsv(buildRestaurantsCsv([source])),
    );
    expect(await fromCsv.restaurants.listPinned()).toMatchObject([expected]);

    const bundle = await buildBundle([source], await repo.visits.listRecent(), [], {
      pinTypes: await repo.pins.listTypes(),
    });
    const checked = validateBundle(serializeBundle(bundle));
    if (!checked.ok) throw new Error(checked.error);
    const full = (await setup()).repo;
    await full.imports.importFullBackup(checked.bundle, () => undefined);
    expect(await full.restaurants.listPinned()).toMatchObject([expected]);
    expect((await full.pins.listTypes()).map((t) => [t.name, t.color, t.icon])).toEqual([
      [red.name, "red", "pin"],
      [green.name, "green", "heart"],
    ]);
  });
});

describe("含む・除外・すべて一致 (UX05・UX06)", () => {
  it("検索と抽選で同じ店になり、除外ラベルが消えても対象は広がらない", async () => {
    const { repo, add } = await setup();
    const a = await repo.tags.createTag("A", "custom");
    const b = await repo.tags.createTag("B", "custom");
    const labels: [string, string[]][] = [
      ["Aのみ", [a.id]],
      ["Bのみ", [b.id]],
      ["両方", [a.id, b.id]],
      ["なし", []],
    ];
    for (const [name, ids] of labels) {
      await repo.tags.setRestaurantTags((await add(name)).id, ids);
    }
    const both = async (criteria: Parameters<typeof repo.restaurants.search>[0]) => {
      const found = (await repo.restaurants.search(criteria)).map((r) => r.name).sort();
      const drawn = (await repo.restaurants.pickCandidates(criteria)).map((r) => r.name).sort();
      expect(drawn).toEqual(found);
      expect(await repo.restaurants.countCandidates(criteria)).toBe(found.length);
      return found;
    };
    expect(await both({ tagIds: [a.id, b.id] })).toHaveLength(3);
    expect(await both({ tagIds: [a.id, b.id], tagMatch: "all" })).toEqual(["両方"]);
    expect(await both({ excludeTagIds: [a.id] })).toEqual(["Bのみ", "なし"]);
    expect(await both({ tagIds: [b.id], excludeTagIds: [a.id] })).toEqual(["Bのみ"]);
    const genre = await repo.genres.createGenre("居酒屋");
    const [shop] = await repo.restaurants.search({ nameQuery: "なし" });
    await repo.genres.setRestaurantGenres(shop.id, [genre.id]);
    expect(await both({ excludeGenreIds: [genre.id] })).toHaveLength(3);

    await repo.tags.deleteTag(a.id);
    expect(await both({ excludeTagIds: [a.id] })).toEqual([]);
  });
});
