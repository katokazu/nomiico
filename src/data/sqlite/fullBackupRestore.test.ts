import { eq } from "drizzle-orm";

import type { BackupBundle } from "@/services/backup/bundle";
import { BUNDLE_APP, BUNDLE_TYPE, BUNDLE_VERSION } from "@/services/backup/bundle";
import { buildRestaurantsCsv } from "@/services/csv/exportCsv";

import { SqliteImportRepository } from "./importRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { genres, visits } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

/**
 * docs/specs/csv-import.md フルバックアップ復元(店舗+ラベル+訪問+画像解決)を検証する。
 */

async function makeRepos(): Promise<{
  db: typeof Database;
  imports: SqliteImportRepository;
  restaurantsRepo: SqliteRestaurantRepository;
}> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return {
    db,
    imports: new SqliteImportRepository(db, async () => TEST_OWNER_ID),
    restaurantsRepo: new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID),
  };
}

function bundle(): BackupBundle {
  return {
    app: BUNDLE_APP,
    type: BUNDLE_TYPE,
    version: BUNDLE_VERSION,
    exportedAt: "2026-07-08T00:00:00.000Z",
    restaurants: [
      {
        ref: "orig-1",
        name: "焼鳥や",
        sourceUrl: "https://tabelog.com/x",
        extraUrls: [],
        thumbnailImage: "img-1",
        genres: ["焼鳥"],
        areas: ["渋谷"],
        tags: ["友人"],
        lists: ["京都旅行", "京都旅行"],
        memo: "カウンター",
        desireLevel: 4,
        favorite: true,
        personalRating: 5,
        hallOfFame: true,
        visited: true,
        visitCount: 1,
        archived: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    visits: [
      {
        restaurantRef: "orig-1",
        visitedAt: "2026-02-01T00:00:00.000Z",
        rating: 5,
        memo: "最高",
        photoImage: "img-2",
      },
      // 存在しない店を指す訪問は無視される。
      { restaurantRef: "missing", visitedAt: "2026-03-01T00:00:00.000Z" },
    ],
    images: { "img-1": "AAAA", "img-2": "BBBB" },
  };
}

const resolver = (id: string) => `file:///restored/${id}.jpg`;

describe("importFullBackup", () => {
  it("restores restaurants, labels, thumbnail and visits with resolved images", async () => {
    const { db, imports, restaurantsRepo } = await makeRepos();
    const result = await imports.importFullBackup(bundle(), resolver);
    expect(result.created).toBe(1);

    const list = await restaurantsRepo.list({ includeArchived: true, includeVisited: true });
    expect(list).toHaveLength(1);
    const r = list[0];
    expect(r.name).toBe("焼鳥や");
    expect(r.personalRating).toBe(5);
    expect(r.hallOfFame).toBe(true);
    expect(r.thumbnailUrl).toBe("file:///restored/img-1.jpg");
    expect(r.genres.map((g) => g.name)).toEqual(["焼鳥"]);
    expect(r.areas.map((a) => a.name)).toEqual(["渋谷"]);
    expect(r.tags.map((t) => t.name)).toEqual(["友人"]);
    // 同じリスト名が重なっていても 1 回だけ所属させる。
    expect(r.lists.map((l) => l.name)).toEqual(["京都旅行"]);

    const visitRows = await db.select().from(visits).where(eq(visits.ownerId, TEST_OWNER_ID));
    expect(visitRows).toHaveLength(1); // "missing" 参照はスキップ
    expect(visitRows[0].restaurantId).toBe(r.id);
    expect(visitRows[0].photoUri).toBe("file:///restored/img-2.jpg");
  });

  it("skips duplicate restaurants (and their visits) on a second restore", async () => {
    const { db, imports } = await makeRepos();
    await imports.importFullBackup(bundle(), resolver);
    const second = await imports.importFullBackup(bundle(), resolver);

    expect(second.created).toBe(0);
    expect(second.skipped).toBe(1);
    // 訪問も二重登録されない。
    const visitRows = await db.select().from(visits).where(eq(visits.ownerId, TEST_OWNER_ID));
    expect(visitRows).toHaveLength(1);
    // ラベルも重複作成されない。
    const genreRows = await db.select().from(genres).where(eq(genres.ownerId, TEST_OWNER_ID));
    expect(genreRows.filter((g) => g.name === "焼鳥")).toHaveLength(1);
  });

  // 「別のお店として保存」した同じURL・同じ店名の店を、復元で片方だけにしない。
  it("restores shops sharing a url or a name inside one backup, with their visits", async () => {
    const { db, imports, restaurantsRepo } = await makeRepos();
    const source = bundle();
    const [base] = source.restaurants;
    source.restaurants = [
      base,
      { ...base, ref: "orig-2", name: "焼鳥や 別館", sourceUrl: `${base.sourceUrl}?utm_source=a` },
      { ...base, ref: "orig-3", name: "同名の店", sourceUrl: undefined },
      { ...base, ref: "orig-4", name: "同名の店", sourceUrl: undefined },
    ];
    source.visits = source.restaurants.map((r) => ({
      restaurantRef: r.ref,
      visitedAt: "2026-02-01T00:00:00.000Z",
    }));

    expect(await imports.importFullBackup(source, resolver)).toMatchObject({
      created: 4,
      skipped: 0,
    });
    expect(await db.select().from(visits)).toHaveLength(4);
    // 端末にそろっていれば、もう一度復元しても増えない。
    expect(await imports.importFullBackup(source, resolver)).toMatchObject({
      created: 0,
      skipped: 4,
    });

    // 軽量CSVの往復でも同じ。
    const other = await makeRepos();
    const csv = buildRestaurantsCsv(
      await restaurantsRepo.list({ includeArchived: true, includeVisited: true }),
    );
    const rows = await other.imports.parseCsv(csv);
    expect(await other.imports.importBackup(rows)).toMatchObject({ created: 4, skipped: 0 });
  });
});
