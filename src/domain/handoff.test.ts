import { HANDOFF_FIELDS, maskForHandoff } from "./handoff";
import type { Restaurant } from "./models";

const SECRET = "ひみつ";
const restaurant: Restaurant = {
  id: "r1",
  name: "正式な店名",
  nickname: `${SECRET}の愛称`,
  emoji: "🍜",
  sourceType: "instagram",
  sourceUrl: `https://example.com/${SECRET}`,
  extraUrls: [`https://example.com/${SECRET}/2`],
  urlLabels: { a: { name: SECRET } } as Restaurant["urlLabels"],
  address: `${SECRET}の住所`,
  phone: SECRET,
  memo: `${SECRET}のメモ`,
  priceRange: "3000",
  thumbnailUrl: `file:///${SECRET}.jpg`,
  photos: [{ path: `file:///${SECRET}.jpg`, focusX: 0.5, focusY: 0.5 }] as never,
  pinnedAt: "2026-01-01T00:00:00.000Z",
  pins: [{ name: SECRET }] as never,
  desireLevel: 5,
  personalRating: 4,
  favorite: true,
  hallOfFame: true,
  visited: true,
  visitCount: 7,
  archived: false,
  genres: [{ id: "g", name: "ラーメン" }] as never,
  areas: [{ id: "a", name: "新宿" }] as never,
  lists: [{ id: "l", name: SECRET }] as never,
  tags: [{ id: "t", name: SECRET }] as never,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  lastVisitedAt: "2026-02-01T00:00:00.000Z",
};

describe("maskForHandoff", () => {
  it("標準では正式な店名・ジャンル・エリア・予算だけを渡す", () => {
    const masked = maskForHandoff(restaurant, []);
    expect(Object.keys(masked).sort()).toEqual(["areas", "budget", "genres", "id", "name"]);
    expect(JSON.stringify(masked)).not.toContain(SECRET);
  });

  it("許可した項目だけを足し、愛称・タグ・ピン・出典・住所は全部許可しても渡さない", () => {
    expect(maskForHandoff(restaurant, ["memo"])).toMatchObject({ memo: `${SECRET}のメモ` });
    expect(maskForHandoff(restaurant, ["memo"])).not.toHaveProperty("desireLevel");
    const all = maskForHandoff(restaurant, HANDOFF_FIELDS);
    for (const key of [
      "nickname",
      "emoji",
      "tags",
      "lists",
      "pins",
      "pinnedAt",
      "sourceUrl",
      "extraUrls",
      "urlLabels",
      "address",
      "phone",
      "createdAt",
    ]) {
      expect(all).not.toHaveProperty(key);
    }
  });
});
