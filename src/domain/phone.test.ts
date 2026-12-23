import { dialablePhone } from "./phone";

describe("dialablePhone (C4)", () => {
  it("区切りや全角を吸収し、番号と読めないものは渡さない", () => {
    expect(dialablePhone("03-1234-5678")).toBe("0312345678");
    expect(dialablePhone("０３（１２３４）５６７８")).toBe("0312345678");
    expect(dialablePhone("TEL: +81 3 1234 5678")).toBe("+81312345678");
    expect(dialablePhone("0120ー123ー456")).toBe("0120123456");
    for (const value of [undefined, "", "予約不可", "110", "03-1234-5678 / 090-1111-2222", "*21*0312345678#"]) {
      expect(dialablePhone(value)).toBeUndefined();
    }
  });
});
