import { isLongText } from "./longText";

describe("長いメモの折りたたみ (VIEW05)", () => {
  it("改行の数と1行の長さの両方で数え、少しはみ出すだけなら折りたたまない", () => {
    expect(isLongText("短いメモ")).toBe(false);
    expect(isLongText(Array(7).fill("行").join("\n"))).toBe(false);
    expect(isLongText(Array(8).fill("行").join("\n"))).toBe(true);
    expect(isLongText("あ".repeat(154))).toBe(false);
    expect(isLongText("あ".repeat(155))).toBe(true);
    // 半角は半分の幅で数える。
    expect(isLongText("a".repeat(300))).toBe(false);
    expect(isLongText("a".repeat(400))).toBe(true);
  });
});
