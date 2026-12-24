import { getTableColumns, getTableName } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";

import { createLocalSqliteRepository } from "./localRepository";
import * as schema from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

describe("画像の参照 (U7)", () => {
  it("店舗・訪問・下書きの画像を、アーカイブ中や別の所有者の分も含めて返す", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    await seedTestOwner(db, "other");
    const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
    const other = createLocalSqliteRepository(db, async () => "other");
    const store = await repo.restaurants.create({
      name: "A",
      sourceType: "manual",
      thumbnailUrl: "file:///x/a.jpg",
    });
    await repo.restaurants.setArchived(store.id, true);
    await repo.visits.addVisit({ restaurantId: store.id, photoUri: "file:///x/b.jpg" });
    await other.drafts.create({ urls: [], imageUri: "file:///x/c.jpg" });
    expect((await repo.images.listAll()).sort()).toEqual([
      "file:///x/a.jpg",
      "file:///x/b.jpg",
      "file:///x/c.jpg",
    ]);
  });

  it("画像を指す列が増えたら、整理の対象から外す処理の更新を促す", () => {
    const columns = Object.values(schema)
      .filter((table) => table instanceof SQLiteTable)
      .flatMap((table) =>
        Object.values(getTableColumns(table)).map((column) => `${getTableName(table)}.${column.name}`),
      )
      .filter((name) => /\.(.*(image|photo|thumbnail).*|path)$/.test(name));
    expect(columns.sort()).toEqual([
      "drafts.image_path",
      "restaurant_photos.path",
      "restaurants.thumbnail_url",
      "visits.photo_uri",
    ]);
  });
});
