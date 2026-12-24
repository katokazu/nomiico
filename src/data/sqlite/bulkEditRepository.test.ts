import {
  BulkEditStaleError,
  planBulkEdit,
  reverseBulkChanges,
  type BulkEdit,
} from "@/domain/bulkEdit";
import { NORMAL_PIN_ID } from "@/domain/pins";

import { createLocalSqliteRepository } from "./localRepository";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "./testDb";

const NOW = "2026-07-10T03:00:00.000Z";

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
  const add = (name: string) => repo.restaurants.create({ name, sourceType: "manual" });
  const [a, b] = [await add("A"), await add("B")];
  const ramen = await repo.genres.createGenre("らーめん");
  const cafe = await repo.genres.createGenre("喫茶");
  const area = await repo.areas.createArea("新橋");
  const red = await repo.pins.createType({ name: "今週行く", color: "red", icon: "pin" });
  const list = await repo.lists.createList("会社");
  await repo.genres.setRestaurantGenres(a.id, [ramen.id]);
  const plan = async (edit: BulkEdit) =>
    planBulkEdit(await repo.restaurants.findByIds([a.id, b.id]), edit, NOW);
  const apply = (changes: Awaited<ReturnType<typeof plan>>) =>
    repo.transaction(() => repo.bulkEdits.apply(changes));
  const read = async (id: string) => (await repo.restaurants.findById(id))!;
  return { db, repo, a, b, ramen, cafe, area, red, list, plan, apply, read };
}

describe("一括編集 (UX08)", () => {
  it("項目ごとに追加・置換・解除し、変わらない店は対象にせず、取り消すと元に戻る", async () => {
    const t = await setup();
    await t.repo.visits.addVisit({ restaurantId: t.b.id, visitedAt: "2026-07-01T03:00:00.000Z" });
    const before = [await t.read(t.a.id), await t.read(t.b.id)];
    expect(await t.plan({ genres: { mode: "add", ids: [t.ramen.id] } })).toHaveLength(1);

    const changes = await t.plan({
      genres: { mode: "replace", ids: [t.cafe.id] },
      areas: { mode: "add", ids: [t.area.id] },
      lists: { mode: "add", ids: [t.list.id] },
      priceRange: "5000",
      desireLevel: 5,
      visited: true,
      pins: { mode: "add", ids: [NORMAL_PIN_ID, t.red.id], release: { kind: "visit" } },
    });
    await t.apply(changes);
    const a = await t.read(t.a.id);
    expect(a).toMatchObject({
      genres: [{ name: "喫茶" }],
      areas: [{ name: "新橋" }],
      lists: [{ name: "会社" }],
      priceRange: "5000",
      desireLevel: 5,
      visited: true,
      pinnedAt: NOW,
      pinRelease: { kind: "visit" },
      pins: [{ type: { name: "今週行く" }, pinnedAt: NOW, release: { kind: "visit" } }],
      // 架空の訪問は作らない。
      visitCount: 0,
    });
    expect(a.lastVisitedAt).toBeUndefined();
    expect((await t.read(t.b.id)).visitCount).toBe(1);

    await t.apply(reverseBulkChanges(changes));
    const after = [await t.read(t.a.id), await t.read(t.b.id)];
    const strip = (items: typeof before) => items.map((item) => ({ ...item, updatedAt: "" }));
    expect(strip(after)).toEqual(strip(before));
  });

  it("予算の指定なしと未訪問に戻しても、訪問の記録は消えない", async () => {
    const t = await setup();
    await t.repo.restaurants.update(t.a.id, { priceRange: "3000" });
    await t.repo.visits.addVisit({ restaurantId: t.a.id, visitedAt: "2026-07-01T03:00:00.000Z" });
    await t.apply(await t.plan({ priceRange: null, visited: false }));
    expect(await t.read(t.a.id)).toMatchObject({
      priceRange: undefined,
      visited: false,
      visitCount: 1,
      lastVisitedAt: "2026-07-01T03:00:00.000Z",
    });
  });

  it("確認後に変わった店・消えた店・消えたラベルがあれば、1件も変えない", async () => {
    const t = await setup();
    const edit: BulkEdit = { genres: { mode: "add", ids: [t.cafe.id] }, desireLevel: 1 };
    let changes = await t.plan(edit);
    await t.repo.restaurants.update(t.b.id, { desireLevel: 4 });
    await expect(t.apply(changes)).rejects.toMatchObject({ names: ["B"] });
    expect((await t.read(t.a.id)).desireLevel).toBe(t.a.desireLevel);

    changes = await t.plan(edit);
    await t.repo.transaction(() => t.repo.trash.trashRestaurants([t.b.id]));
    await expect(t.apply(changes)).rejects.toBeInstanceOf(BulkEditStaleError);

    changes = await t.plan(edit);
    await t.repo.genres.deleteGenre(t.cafe.id);
    await expectConstraintError(t.apply(changes));
    expect(await t.read(t.a.id)).toMatchObject({
      desireLevel: t.a.desireLevel,
      genres: [{ name: "らーめん" }],
    });
  });
});
