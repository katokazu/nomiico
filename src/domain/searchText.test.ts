import { buildSearchText, describeSearchMatch, normalizeSearchText, strictNameKey } from "./searchText";

describe("normalizeSearchText", () => {
  it("かな・全半角・大小文字・空白の違いを吸収する", () => {
    const keys = ["とり 吉", "トリ吉", "ﾄﾘ吉", "とり　吉"].map(normalizeSearchText);
    expect(new Set(keys).size).toBe(1);
    expect(normalizeSearchText("ＣＡＦＥ ガスト")).toBe("cafeがすと");
    expect(normalizeSearchText("ｶﾞｽﾄ")).toBe("がすと");
    expect(normalizeSearchText(undefined)).toBe("");
  });

  it("取り込みの重複判定キーでは、かなと空白の違いを区別する", () => {
    expect(strictNameKey("とり吉")).not.toBe(strictNameKey("トリ吉"));
    expect(strictNameKey(" ＡＢＣ ")).toBe("abc");
  });
});

describe("describeSearchMatch", () => {
  const base = { name: "とり吉", address: "渋谷区1-2", memo: "駅から近い\n田中さんのおすすめ", tags: [], genres: [], areas: [] };

  it("店名で一致したときは理由を出さず、それ以外は一致した場所を示す", () => {
    expect(describeSearchMatch(base, "トリ")).toBeUndefined();
    expect(describeSearchMatch(base, "たなか")).toBeUndefined(); // 漢字の読みは推定しない
    expect(describeSearchMatch(base, "田中")).toBe("メモに一致: 田中さんのおすすめ");
    expect(describeSearchMatch(base, "渋谷")).toBe("住所に一致: 渋谷区1-2");
    const area = { id: "a", name: "シブヤ", isSystem: false };
    expect(describeSearchMatch({ ...base, areas: [area] }, "しぶ")).toBe("エリア「シブヤ」に一致");
  });

  it("本文は住所とメモを行で分け、またがった一致を作らない", () => {
    expect(buildSearchText({ address: "渋谷", memo: "田中" })).toBe("渋谷\n田中");
  });
});
