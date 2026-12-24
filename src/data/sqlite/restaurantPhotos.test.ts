import { toPhoto } from "@/domain/photos";

import { createLocalSqliteRepository } from "./localRepository";
import { createOldTestDb, createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

const owner = async () => TEST_OWNER_ID;

describe("複数の店舗写真 (UX10)", () => {
  it("旧DBの画像を最初の表紙として引き継ぐ", async () => {
    const { db, sqlite, upgrade } = createOldTestDb(19);
    sqlite.exec(`INSERT INTO app_user (id, created_at) VALUES ('${TEST_OWNER_ID}', '2026-01-01');
      INSERT INTO restaurants (id, owner_id, name, source_type, thumbnail_url, created_at, updated_at)
      VALUES ('r1', '${TEST_OWNER_ID}', 'とり吉', 'manual', 'images/old.jpg', '2026-01-01', '2026-01-01'),
             ('r2', '${TEST_OWNER_ID}', '写真なし', 'manual', NULL, '2026-01-01', '2026-01-01');`);
    upgrade();
    const repo = createLocalSqliteRepository(db, owner);
    const old = await repo.restaurants.findById("r1");
    expect(old?.photos).toHaveLength(1);
    expect(old?.photos?.[0]).toMatchObject({ uri: old?.thumbnailUrl, focusX: 0.5, focusY: 0.5 });
    expect((await repo.restaurants.findById("r2"))?.photos ?? []).toEqual([]);
  });

  it("並べ替え・削除で表紙が追従し、訪問の写真は残り、愛称でも探せる", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = createLocalSqliteRepository(db, owner);
    const [a, b, c] = ["a", "b", "c"].map((name) => toPhoto(`file:///x/${name}.jpg`));
    const { id } = await repo.restaurants.create({ name: "正式名", sourceType: "manual" });
    const shop = await repo.restaurants.update(id, {
      nickname: "カドノミセ",
      photos: [a, b, c],
    });
    await repo.visits.addVisit({ restaurantId: shop.id, photoUri: "file:///x/visit.jpg" });
    expect(shop.thumbnailUrl).toBe(a.uri);
    const moved = await repo.restaurants.update(shop.id, { photos: [c, { ...b, focusX: 0.1 }] });
    expect(moved).toMatchObject({ thumbnailUrl: c.uri, photos: [c, { ...b, focusX: 0.1 }] });
    const none = await repo.restaurants.update(shop.id, { photos: [] });
    expect(none.thumbnailUrl).toBeUndefined();
    expect(await repo.images.listAll()).toEqual(["file:///x/visit.jpg"]);

    for (const nameQuery of ["かどのみせ", "正式名"]) {
      expect(await repo.restaurants.search({ nameQuery })).toHaveLength(1);
    }
  });
});
