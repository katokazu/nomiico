import type { Restaurant } from "@/domain/models";

import {
  buildRestaurantShareText,
  canonicalPlaceUrl,
  defaultShareIntro,
  toShareItem,
} from "./buildRestaurantShareText";

const SECRET = "SECRET-識別用";

function restaurant(patch: Partial<Restaurant> = {}): Restaurant {
  return {
    id: SECRET,
    name: "とり吉",
    sourceType: "manual",
    desireLevel: 5,
    favorite: true,
    personalRating: 4,
    hallOfFame: true,
    visited: true,
    visitCount: 3,
    archived: false,
    genres: [{ id: "g", name: SECRET, isSystem: false }],
    areas: [],
    lists: [{ id: "l", name: SECRET }],
    tags: [{ id: "t", name: SECRET, category: "custom", isSystem: false }],
    memo: SECRET,
    phone: SECRET,
    address: SECRET,
    thumbnailUrl: SECRET,
    pinnedAt: SECRET,
    createdAt: SECRET,
    updatedAt: SECRET,
    lastVisitedAt: SECRET,
    ...patch,
  };
}

const area = (name: string) => [{ id: "a", name, isSystem: false }];
const text = (list: Restaurant[], intro = "ここどう？", signature = true) =>
  buildRestaurantShareText(list.map(toShareItem), { intro, signature });
const search = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

describe("buildRestaurantShareText", () => {
  it("複数の店は番号と問いかけを付け、空の項目と区切りを省く", () => {
    const list = [
      restaurant({ areas: area("新宿"), priceRange: "5000" }),
      restaurant({ name: "餃子酒場 □□", areas: area("新宿") }),
      restaurant({ name: "A&B?", priceRange: "3000" }),
    ];
    expect(text(list, defaultShareIntro("candidates", 3))).toBe(
      [
        "今度このへんどう？",
        `① とり吉\n新宿 / 〜5,000円\n${search("とり吉 新宿")}`,
        `② 餃子酒場 □□\n新宿\n${search("餃子酒場 □□ 新宿")}`,
        `③ A&B?\n〜3,000円\n${search("A&B?")}`,
        "どこがいい？\nnomiicoで選びました",
      ].join("\n\n"),
    );
  });

  it("1店は番号を付けず、冒頭文と署名を空にできる", () => {
    expect(text([restaurant()], " ", false)).toBe(`とり吉\n${search("とり吉")}`);
    expect(defaultShareIntro("candidates", 1)).toBe("ここどう？");
    expect(defaultShareIntro("decided", 1)).toBe("ここに決まったよ");
    expect(buildRestaurantShareText([], { intro: "", signature: false })).toBe("");
  });

  it("個人的な情報を本文に混ぜない", () => {
    for (const signature of [true, false]) {
      expect(text([restaurant(), restaurant()], "", signature)).not.toContain(SECRET);
    }
  });

  it("追加URLだけに地図があってもその1件を使い、地図以外の出典は渡さない", () => {
    const map = "https://maps.app.goo.gl/AbC123";
    const result = text([restaurant({ sourceUrl: "https://tabelog.com/x", extraUrls: [map] })]);
    expect(result).toContain(map);
    expect(result).not.toContain("tabelog");
  });

  it("認証情報・現在地・経路を含む地図URLは検索URLに作り直す", () => {
    const unsafe = [
      "https://user:pass@www.google.com/maps/place/x",
      "https://www.google.com/maps/dir/自宅/とり吉",
      "https://www.google.com/maps/@35.68,139.76,15z",
      "https://www.google.com/maps/place/x?authuser=1&token=abc",
      "https://www.google.com/maps/d/viewer?mid=1",
      "https://www.google.com/search?q=x",
      "http://www.google.com/maps/place/x",
      "https://google.com.evil.example/maps/place/x",
      "javascript:alert(1)",
      "https://www.google.com/maps/place/x#token=abc",
      "https://www.google.com/maps/search/ramen/@35.68,139.76,17z",
      "https://www.google.com/maps/place/MQ5W%2BXX+Chiyoda,+Tokyo",
      "https://maps.google.com/?q=8Q7XMQ5W+XX",
      "https://www.google.com/maps/dir/自宅/店/data=!1s0x1:0x2",
      "https://www.google.com/maps/place/35.68,139.76",
      "https://www.google.com/maps/search/?api=1&query=35.68%2C139.76",
      "https://maps.google.com/?q=loc:35.68+139.76",
      "https://www.google.com/maps/place/35%C2%B041'22.2%22N+139%C2%B041'30.1%22E/@35.6,139.6,17z",
      "https://maps.google.com/?q=",
    ];
    for (const sourceUrl of unsafe) {
      expect(canonicalPlaceUrl(sourceUrl)).toBeUndefined();
      expect(text([restaurant({ sourceUrl })])).toContain(search("とり吉"));
    }
    // 店を指すIDだけを残し、表示位置や追加のクエリは落とす。
    expect(
      canonicalPlaceUrl(
        "https://www.google.com/maps/place/とり吉/@35.6,139.7,17z/data=!3m1!4b1!4m6!3m5!1s0x60188b:0xff!8m2!3d35.6!4d139.7?entry=ttu#x",
      ),
    ).toBe("https://www.google.com/maps?cid=255");
    expect(canonicalPlaceUrl("https://maps.google.com/?cid=123&q=35.6,139.7")).toBe(
      "https://www.google.com/maps?cid=123",
    );
    expect(canonicalPlaceUrl("https://maps.app.goo.gl/AbC?g_st=il#x")).toBe("https://maps.app.goo.gl/AbC");
  });
});
