import { linkify } from "./linkify";
import { coverFirst, coverLayout, mergePhotos, replaceCover, toPhoto } from "./photos";
import { displayName, visitCountLabel } from "./restaurantDisplay";
import { findUrlLabel, parseUrlLabels, pruneUrlLabels, urlTitle } from "./urlLabels";

describe("メモ内のURL (QUICK02)", () => {
  const urls = (text: string) => linkify(text).flatMap((part) => part.url ?? []);
  it("HTTP(S) だけをリンクにし、末尾の句読点を含めない", () => {
    expect(urls("見て https://a.example/x?y=1, と http://b.example。")).toEqual([
      "https://a.example/x?y=1",
      "http://b.example",
    ]);
    expect(urls("(https://a.example/x_(1)) javascript:alert(1) tel:03 ftp://a.example")).toEqual([
      "https://a.example/x_(1)",
    ]);
  });
  it("分けた部分をつなぐと元の文になる", () => {
    const text = "前\nhttps://a.example/x. 後ろ「https://b.example」";
    expect(
      linkify(text)
        .map((part) => part.text)
        .join(""),
    ).toBe(text);
    expect(linkify("")).toEqual([]);
  });
});

describe("訪問回数と愛称 (QUICK03・QUICK05)", () => {
  it("節目と常連を示し、0回は出さない", () => {
    expect([0, 1, 2, 3, 10, 11].map(visitCountLabel)).toEqual([
      undefined,
      "初訪問",
      "2回",
      "3回目",
      "10回目",
      "常連・11回",
    ]);
  });
  it("一覧では愛称を優先する", () => {
    expect(displayName({ name: "正式名", nickname: "あだ名" })).toBe("あだ名");
    expect(displayName({ name: "正式名" })).toBe("正式名");
  });
});

describe("URLの名前 (UX09)", () => {
  const labels = {
    "https://a.example/1": { name: "昼の献立", purpose: "menu" as const },
    "https://b.example": { purpose: "official" as const },
  };
  it("並べ替えや途中の削除でずれず、URLを消せば名前も消える", () => {
    expect(pruneUrlLabels(["https://b.example", "https://a.example/1"], labels)).toEqual(labels);
    expect(pruneUrlLabels(["https://a.example/1"], labels)).toEqual({
      "https://a.example/1": labels["https://a.example/1"],
    });
    expect(pruneUrlLabels(["https://c.example"], labels)).toBeUndefined();
  });
  it("付けた名前、用途、サービス名の順に見出しにする", () => {
    expect(urlTitle("https://a.example/1", labels)).toBe("昼の献立");
    expect(urlTitle("https://b.example", labels)).toBe("公式サイト");
    expect(urlTitle("https://www.instagram.com/p/1", labels)).toBe("Instagram");
    expect(urlTitle("https://c.example", labels)).toBeUndefined();
  });
  it("壊れた値を読んでも止まらない", () => {
    expect(parseUrlLabels({ x: { name: 1, purpose: "bad" }, y: null })).toBeUndefined();
    expect(parseUrlLabels("x")).toBeUndefined();
    expect(findUrlLabel("constructor", {})).toBeUndefined();
  });
});

describe("店舗写真 (UX10・QUICK04)", () => {
  const [a, b, c] = ["a", "b", "c"].map((uri) => toPhoto(uri));
  it("表紙を消すと、残る先頭が表紙になる", () => {
    expect(replaceCover([a, b, c], undefined)).toEqual([b, c]);
    expect(replaceCover([a, b], "c")).toEqual([c, b]);
    expect(replaceCover([a, b], "a")).toEqual([a, b]);
  });
  it("まとめるときは重ねずに残し、選んだ1枚を表紙にする", () => {
    expect(coverFirst(mergePhotos([a, b], [b, c]), "c")).toEqual([c, a, b]);
  });
  it("見せたい位置を中央に寄せ、枠に余白を出さない", () => {
    const frame = { width: 100, height: 100 };
    const image = { width: 100, height: 400 };
    const top = (focusY: number) => coverLayout(frame, image, { focusX: 0.5, focusY }).top;
    expect([top(0), top(0.5), top(1)]).toEqual([0, -150, -300]);
    expect(top(0.25)).toBe(-50);
  });
});
