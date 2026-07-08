import { SqliteRestaurantRepository } from "@/data/sqlite/restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import type { db as Database } from "@/data/sqlite/client";

import { ValidationError, saveFromShareIntent, saveManual, updateManual } from "./saveService";

/**
 * docs/testing/strategy.md #MVPで必ずカバーするケース の保存/手動登録まわりを検証する。
 */

async function makeRepo(): Promise<SqliteRestaurantRepository> {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  return new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
}

describe("saveManual", () => {
  it("saves with only a name (minimal manual entry)", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, { name: "焼鳥や" });

    expect(restaurant.name).toBe("焼鳥や");
    expect(restaurant.sourceType).toBe("manual");
    expect(restaurant.desireLevel).toBe(3);
  });

  it("rejects an empty name", async () => {
    const repo = await makeRepo();
    await expect(saveManual(repo, { name: "   " })).rejects.toBeInstanceOf(ValidationError);
  });

  it("detects source_type from a manually entered url", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "町中華",
      sourceUrls: ["https://tabelog.com/tokyo/A1301/A130101/13000000/"],
    });

    expect(restaurant.sourceType).toBe("tabelog");
  });

  it("keeps only non-empty url fields: first becomes sourceUrl, rest extraUrls", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "多URLの店",
      sourceUrls: [
        "  ",
        "https://tabelog.com/tokyo/A1301/",
        "",
        "https://www.instagram.com/p/abc/",
      ],
    });

    expect(restaurant.sourceUrl).toBe("https://tabelog.com/tokyo/A1301/");
    expect(restaurant.extraUrls).toEqual(["https://www.instagram.com/p/abc/"]);
  });

  it("saves a camera or image based entry as screenshot with a thumbnail", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "写真から登録",
      sourceType: "screenshot",
      thumbnailUrl: "file:///tmp/photo.jpg",
    });

    expect(restaurant.sourceType).toBe("screenshot");
    expect(restaurant.thumbnailUrl).toBe("file:///tmp/photo.jpg");
  });

  it("does not fetch remote metadata for a manually entered url", async () => {
    const repo = await makeRepo();
    const restaurant = await saveManual(repo, {
      name: "町中華",
      sourceUrls: ["https://example.com/shop"],
    });

    expect(restaurant.name).toBe("町中華");
    expect(restaurant.thumbnailUrl).toBeUndefined();
  });
});

describe("updateManual", () => {
  it("updates an existing restaurant", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, { name: "更新前" });

    const updated = await updateManual(repo, created.id, {
      name: "更新後",
      desireLevel: 5,
      priceRange: "3000円",
    });

    expect(updated.name).toBe("更新後");
    expect(updated.desireLevel).toBe(5);
    expect(updated.priceRange).toBe("3000円");
  });

  it("rejects clearing the name to empty", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, { name: "編集対象" });

    await expect(updateManual(repo, created.id, { name: "" })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("clears all urls when every url field is emptied", async () => {
    const repo = await makeRepo();
    const created = await saveManual(repo, {
      name: "URL持ちの店",
      sourceUrls: ["https://tabelog.com/tokyo/A1301/", "https://example.com/"],
    });

    const updated = await updateManual(repo, created.id, {
      name: "URL持ちの店",
      sourceUrls: ["", "  "],
    });

    expect(updated.sourceUrl).toBeUndefined();
    expect(updated.extraUrls).toBeUndefined();
  });
});

describe("saveFromShareIntent", () => {
  it("saves a direct weburl share and detects source_type", async () => {
    const repo = await makeRepo();
    const result = await saveFromShareIntent(repo, {
      type: "weburl",
      webUrl: "https://www.instagram.com/p/abc123/",
    });

    expect(result.isNew).toBe(true);
    expect(result.restaurant.sourceType).toBe("instagram");
    expect(result.restaurant.sourceUrl).toBe("https://www.instagram.com/p/abc123/");
  });

  it("extracts the first url from shared text", async () => {
    const repo = await makeRepo();
    const result = await saveFromShareIntent(repo, {
      type: "text",
      text: "この店気になる https://tabelog.com/tokyo/A1301/ 見て",
    });

    expect(result.restaurant.sourceType).toBe("tabelog");
    expect(result.restaurant.sourceUrl).toBe("https://tabelog.com/tokyo/A1301/");
  });

  it("does not create a duplicate for an already-saved url", async () => {
    const repo = await makeRepo();
    const first = await saveFromShareIntent(repo, {
      type: "weburl",
      webUrl: "https://example.com/shop",
    });
    const second = await saveFromShareIntent(repo, {
      type: "weburl",
      webUrl: "https://example.com/shop?utm_source=ig",
    });

    expect(second.isNew).toBe(false);
    expect(second.restaurant.id).toBe(first.restaurant.id);
  });

  it("saves image-only shares as screenshot with a thumbnail", async () => {
    const repo = await makeRepo();
    const result = await saveFromShareIntent(repo, {
      type: "media",
      files: [{ path: "file:///tmp/shared.jpg" }],
    });

    expect(result.restaurant.sourceType).toBe("screenshot");
    expect(result.restaurant.thumbnailUrl).toBe("file:///tmp/shared.jpg");
  });

  it("saves plain text without a url as a manual entry using the text as the name", async () => {
    const repo = await makeRepo();
    const result = await saveFromShareIntent(repo, {
      type: "text",
      text: "ことぶき",
    });

    expect(result.restaurant.sourceType).toBe("manual");
    expect(result.restaurant.name).toBe("ことぶき");
  });

  it("extracts name and address from a Tabelog copy/share block", async () => {
    const repo = await makeRepo();
    const result = await saveFromShareIntent(repo, {
      type: "text",
      text: [
        "おだしKOISHIKAWA",
        "050-5592-4993",
        "東京都文京区小石川5-5-1 内田ビル B1F",
        "https://tabelog.com/tokyo/A1323/A132302/13290061/",
      ].join("\n"),
    });

    expect(result.isNew).toBe(true);
    expect(result.restaurant.name).toBe("おだしKOISHIKAWA");
    expect(result.restaurant.address).toBe("東京都文京区小石川5-5-1 内田ビル B1F");
    expect(result.restaurant.sourceType).toBe("tabelog");
    expect(result.restaurant.sourceUrl).toBe("https://tabelog.com/tokyo/A1323/A132302/13290061/");
  });
});
