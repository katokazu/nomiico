import { addPhotos, coverFirst, coverLayout, mergePhotos, replaceCover, toPhoto } from "./photos";
import { findUrlLabel, pruneUrlLabels, suggestUrlLabel, urlTitle } from "./urlLabels";

const uris = (photos: { uri: string }[]) => photos.map(({ uri }) => uri);

describe("店舗写真 (UX10・QUICK04)", () => {
  it("重ねずに足し、表紙を外すと残りの先頭が表紙になる", () => {
    const photos = addPhotos([toPhoto("a")], ["b", "a", "b", "c"]);
    expect(uris(photos)).toEqual(["a", "b", "c"]);
    expect(uris(replaceCover(photos, undefined))).toEqual(["b", "c"]);
    expect(uris(replaceCover(photos, "c"))).toEqual(["c", "b"]);
    expect(uris(coverFirst(photos, "c"))).toEqual(["c", "a", "b"]);
    expect(uris(mergePhotos(photos, [toPhoto("c"), toPhoto("d")]))).toEqual(["a", "b", "c", "d"]);
  });

  it("選んだ点を中央へ寄せ、余白が出る手前で止める", () => {
    const frame = { width: 100, height: 100 };
    const wide = { width: 400, height: 200 };
    expect(coverLayout(frame, wide, { focusX: 0.5, focusY: 0.5 })).toEqual({
      width: 200,
      height: 100,
      left: -50,
      top: 0,
    });
    expect(coverLayout(frame, wide, { focusX: 0, focusY: 0 }).left).toBe(0);
    expect(coverLayout(frame, wide, { focusX: 1, focusY: 1 }).left).toBe(-100);
  });

  it("壊れた位置は中央に戻す", () => {
    expect(toPhoto("a", Number.NaN, 9)).toEqual({ uri: "a", focusX: 0.5, focusY: 1 });
  });
});

describe("URLの名前と用途 (UX09)", () => {
  it("ドメインから提案し、付けた名前はURLについて回る", () => {
    const menu = "https://example.com/menu";
    const labels = {
      [menu]: { name: "昼のメニュー" },
      "https://gone.example/": { name: "消えた" },
    };
    expect(suggestUrlLabel("https://tabelog.com/x")?.name).toBe("食べログ");
    expect(suggestUrlLabel("https://example.com")).toBeUndefined();
    expect(urlTitle(menu, labels)).toBe("昼のメニュー");
    expect(
      urlTitle("https://example.com/", { "https://example.com/": { purpose: "official" } }),
    ).toBe("公式サイト");
    expect(findUrlLabel(`${menu}?utm_source=x`, labels)?.name).toBe("昼のメニュー");
    expect(pruneUrlLabels(["https://b.example/", menu], labels)).toEqual({
      [menu]: { name: "昼のメニュー" },
    });
  });
});
