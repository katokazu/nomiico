import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import { looksLikeImage } from "@/services/media/imageCheck";

import { buildDiagnostics, buildDiagnosticsText, type DiagnosticsInput } from "./diagnostics";

jest.mock("expo-secure-store", () => ({}));
jest.mock("expo-image-manipulator", () => ({}));
jest.mock("expo-file-system/legacy", () => ({ documentDirectory: "file:///app/" }));

const good: DiagnosticsInput = {
  appVersion: "1.0.0",
  platform: "android 34",
  schema: { applied: 19, expected: 19 },
  healthy: true,
  counts: { restaurants: 2, visits: 1, drafts: 0, trash: 0 },
  images: { count: 1, bytes: 1000, broken: 0 },
  freeBytes: 1e10,
  notifications: { enabled: true, permission: "granted", scheduled: 3 },
  exports: { csv: { generatedAt: "2026-01-01T00:00:00.000Z" } },
  lowSpaceBytes: 1e8,
};

describe("診断 (SAFE06)", () => {
  it("問題が無ければすべて正常", () => {
    expect(buildDiagnostics(good).every((item) => item.status === "ok")).toBe(true);
  });

  it("要確認には対処を添え、取れなかった項目は確認不可にする", () => {
    const items = buildDiagnostics({
      ...good,
      schema: { applied: 20, expected: 19 },
      healthy: undefined,
      images: { count: 3, bytes: 0, broken: 2 },
      freeBytes: 10,
      notifications: { enabled: true, permission: "denied", scheduled: 0 },
      exports: {},
    });
    const by = Object.fromEntries(items.map((item) => [item.key, item]));
    for (const key of ["schema", "images", "space", "notifications", "export"]) {
      expect(by[key].status).toBe("attention");
      expect(by[key].advice).toBeTruthy();
    }
    expect(by.health.status).toBe("unknown");
    expect(by.images.action).toBe("missing-images");
  });

  it("コピーする文面に、店名・メモ・URL・パス・所有者IDが入らない", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
    const shop = await repo.restaurants.create({
      name: "秘密の店",
      sourceType: "manual",
      sourceUrl: "https://example.com/x",
      thumbnailUrl: "images/secret.jpg",
    });
    await repo.restaurants.update(shop.id, { memo: "秘密のメモ" });
    await repo.visits.addVisit({ restaurantId: shop.id, companion: "秘密の人" });
    expect(await repo.diagnostics.isHealthy()).toBe(true);
    const text = buildDiagnosticsText(
      buildDiagnostics({ ...good, counts: await repo.diagnostics.counts() }),
    );
    expect(text).toContain("お店1・記録1");
    expect(text).not.toMatch(/秘密|https?:|images\/|file:/);
    expect(text).not.toContain(TEST_OWNER_ID);
    expect(text).not.toContain(shop.id);
  });
});

describe("画像の欠損 (SAFE07)", () => {
  it("画像の形式を先頭で見分ける", () => {
    const head = (text: string) => Buffer.from(text, "latin1").toString("base64");
    expect(looksLikeImage(head("\xff\xd8\xff\xe0abcdefgh"))).toBe(true);
    expect(looksLikeImage(head("RIFFxxxxWEBP"))).toBe(true);
    expect(looksLikeImage(head("\0\0\0\x18ftypheic"))).toBe(true);
    expect(looksLikeImage(head("<html><body>"))).toBe(false);
  });

  it("参照の一覧から差し替え・解除でき、別の写真に変わっていたら上書きしない", async () => {
    const db = createTestDb();
    await seedTestOwner(db);
    const repo = createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
    const shop = await repo.restaurants.create({
      name: "店",
      sourceType: "manual",
      thumbnailUrl: "images/a.jpg",
    });
    await repo.visits.addVisit({ restaurantId: shop.id, photoUri: "images/v.jpg" });
    const references = await repo.images.listReferences();
    expect(references.map((item) => [item.kind, item.path])).toEqual([
      ["restaurant", "images/a.jpg"],
      ["visit", "images/v.jpg"],
    ]);
    expect(await repo.images.replaceReference(references[0], "file:///app/images/b.jpg")).toBe(
      true,
    );
    expect(await repo.images.replaceReference(references[0], undefined)).toBe(false);
    expect(await repo.images.replaceReference(references[1], undefined)).toBe(true);
    expect(await repo.images.listAll()).toEqual(["images/b.jpg"]);
    expect(await repo.visits.listRecent()).toHaveLength(1);
  });
});
