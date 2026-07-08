import { buildRestaurantsCsv, EXPORT_HEADERS } from "./exportCsv";
import {
  detectMapping,
  looksLikeBackup,
  looksLikeTakeout,
  parseBackupRow,
} from "./importFormat";
import { parseCsvWithHeader } from "./csv";
import type { Restaurant } from "@/domain/models";

describe("format detection", () => {
  const takeoutHeaders = ["Title", "URL", "Note"];

  it("recognizes the app export as backup, not takeout", () => {
    expect(looksLikeBackup(EXPORT_HEADERS)).toBe(true);
    expect(looksLikeTakeout(EXPORT_HEADERS)).toBe(false);
  });

  it("recognizes Google Takeout as takeout, not backup", () => {
    expect(looksLikeTakeout(takeoutHeaders)).toBe(true);
    expect(looksLikeBackup(takeoutHeaders)).toBe(false);
  });

  it("rejects a CSV with neither a name nor url column", () => {
    expect(looksLikeTakeout(["foo", "bar"])).toBe(false);
    expect(looksLikeBackup(["foo", "bar"])).toBe(false);
  });

  it("maps takeout columns", () => {
    expect(detectMapping(takeoutHeaders)).toEqual({ name: "Title", url: "URL", note: "Note" });
  });
});

describe("parseBackupRow", () => {
  it("returns null when the name is empty", () => {
    expect(parseBackupRow({ name: "", source_url: "https://x.test" })).toBeNull();
  });

  it("parses multi-values, ratings and boolean flags", () => {
    const record = parseBackupRow({
      name: "焼鳥や",
      source_url: "https://tabelog.com/a",
      extra_urls: "https://insta.test/a|https://x.test/b",
      genres: "焼鳥|居酒屋",
      areas: "渋谷",
      tags: "友人|デート",
      desire_level: "4",
      favorite_level: "3",
      personal_rating: "5",
      hall_of_fame: "1",
      visited: "1",
      visit_count: "2",
      archived: "0",
    });
    expect(record).toMatchObject({
      name: "焼鳥や",
      sourceUrl: "https://tabelog.com/a",
      extraUrls: ["https://insta.test/a", "https://x.test/b"],
      genres: ["焼鳥", "居酒屋"],
      areas: ["渋谷"],
      tags: ["友人", "デート"],
      desireLevel: 4,
      favoriteLevel: 3,
      personalRating: 5,
      hallOfFame: true,
      visited: true,
      visitCount: 2,
      archived: false,
    });
  });

  it("clamps ratings and defaults missing numbers", () => {
    const record = parseBackupRow({ name: "x", desire_level: "9", personal_rating: "" });
    expect(record?.desireLevel).toBe(5);
    expect(record?.personalRating).toBe(0);
  });

  it("keeps remote thumbnails but drops local file paths", () => {
    expect(parseBackupRow({ name: "x", thumbnail_url: "https://img.test/a.jpg" })?.thumbnailUrl).toBe(
      "https://img.test/a.jpg",
    );
    expect(
      parseBackupRow({ name: "x", thumbnail_url: "file:///data/user/0/app/cache/a.jpg" })?.thumbnailUrl,
    ).toBeUndefined();
  });
});

describe("export → parseBackupRow round trip", () => {
  it("survives a full round trip through CSV", () => {
    const restaurant = {
      id: "r1",
      name: "焼鳥や",
      sourceUrl: "https://tabelog.com/x",
      extraUrls: ["https://insta.test/a"],
      sourceType: "tabelog",
      memo: "カウンターが良い",
      desireLevel: 4,
      favoriteLevel: 3,
      personalRating: 5,
      hallOfFame: true,
      visited: true,
      visitCount: 2,
      archived: false,
      genres: [{ id: "g1", name: "焼鳥", isSystem: false }],
      areas: [{ id: "a1", name: "渋谷", isSystem: false }],
      tags: [{ id: "t1", name: "友人", category: "situation", isSystem: true }],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as Restaurant;

    const csv = buildRestaurantsCsv([restaurant]);
    const { rows } = parseCsvWithHeader(csv);
    const record = parseBackupRow(rows[0]);
    expect(record).toMatchObject({
      name: "焼鳥や",
      sourceUrl: "https://tabelog.com/x",
      genres: ["焼鳥"],
      areas: ["渋谷"],
      tags: ["友人"],
      memo: "カウンターが良い",
      hallOfFame: true,
      visited: true,
      visitCount: 2,
    });
  });
});
