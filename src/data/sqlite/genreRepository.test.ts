import { SqliteGenreRepository } from "./genreRepository";
import { restaurants, restaurantGenres } from "./schema";
import { createTestDb, expectConstraintError, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

describe("SqliteGenreRepository", () => {
  async function makeRepo() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    return new SqliteGenreRepository(db, async () => TEST_OWNER_ID);
  }

  it("seeds preset genres with icon/color and is idempotent", async () => {
    const genres = await makeRepo();
    await genres.seedSystemGenres();
    await genres.seedSystemGenres();

    const all = await genres.listGenres();
    expect(all).toHaveLength(5);
    expect(all.every((genre) => genre.isSystem)).toBe(true);
    expect(all.map((genre) => genre.name)).toEqual(
      expect.arrayContaining(["焼肉", "焼鳥", "ラーメン", "カフェ", "居酒屋"]),
    );
    expect(all.find((genre) => genre.name === "カフェ")?.icon).toBe("cafe");
    expect(all.find((genre) => genre.name === "焼肉")?.color).toBe("#EF4444");
  });

  it("does not overwrite a user-created genre with the same name on seeding", async () => {
    const genres = await makeRepo();
    const mine = await genres.createGenre("カフェ", "heart", "#EC4899");

    await genres.seedSystemGenres();

    const found = (await genres.listGenres()).find((genre) => genre.name === "カフェ");
    expect(found?.id).toBe(mine.id);
    expect(found?.icon).toBe("heart");
    expect(found?.isSystem).toBe(false);
  });

  it("creates a genre with icon and color", async () => {
    const genres = await makeRepo();
    const created = await genres.createGenre("イタリアン", "pizza", "#10B981");

    expect(created.name).toBe("イタリアン");
    expect(created.icon).toBe("pizza");
    expect(created.color).toBe("#10B981");
    expect(created.isSystem).toBe(false);
  });

  it("rejects duplicated genre names", async () => {
    const genres = await makeRepo();
    await genres.createGenre("イタリアン");
    await expectConstraintError(genres.createGenre("イタリアン"));
  });

  it("updates, counts and deletes with M2M links", async () => {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    const genres = new SqliteGenreRepository(db, async () => TEST_OWNER_ID);
    const yakiniku = await genres.createGenre("焼肉", "flame", "#EF4444");

    const now = new Date().toISOString();
    await db.insert(restaurants).values({
      id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
      sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
    });
    await genres.setRestaurantGenres("r1", [yakiniku.id]);

    const withCounts = await genres.listGenresWithCounts();
    expect(withCounts.find((g) => g.id === yakiniku.id)?.restaurantCount).toBe(1);

    const renamed = await genres.updateGenre(yakiniku.id, { name: "焼き肉" });
    expect(renamed.name).toBe("焼き肉");

    await genres.deleteGenre(yakiniku.id);
    expect(await genres.listGenres()).toHaveLength(0);
    const links = await db.select().from(restaurantGenres);
    expect(links).toHaveLength(0); // CASCADE
  });
});
