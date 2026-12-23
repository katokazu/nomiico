import { isProvisionalName, unorganizedReasons } from "./unorganized";

describe("未整理のお店 (A9)", () => {
  it("旧版が付けた仮名だけを仮名とみなす", () => {
    for (const name of ["名称未設定", "スクリーンショットの店", "保存した店", "tabelog.com の店"]) {
      expect(isProvisionalName(name)).toBe(true);
    }
    for (const name of ["いつもの店", "東京 の店", "A.B の食堂", "とり吉"]) {
      expect(isProvisionalName(name)).toBe(false);
    }
  });
  it("理由を複数持てる", () => {
    const label = { id: "1", name: "渋谷" };
    expect(unorganizedReasons({ name: "名称未設定", areas: [], genres: [] })).toEqual(["name", "area", "genre"]);
    expect(unorganizedReasons({ name: "とり吉", areas: [label], genres: [label] } as never)).toEqual([]);
  });
});
