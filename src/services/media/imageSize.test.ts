import { planImageWidth } from "./imageSize";

describe("planImageWidth (U6)", () => {
  it("大きな写真は縦横比を保って短辺1440に縮小し、スクショや小さい画像はそのままにする", () => {
    expect(planImageWidth(4032, 3024)).toBe(1920);
    expect(planImageWidth(3024, 4032)).toBe(1440);
    expect(planImageWidth(1440, 3200)).toBeNull();
    expect(planImageWidth(1080, 12000)).toBeNull();
    expect(planImageWidth(0, 0)).toBeNull();
  });
});
