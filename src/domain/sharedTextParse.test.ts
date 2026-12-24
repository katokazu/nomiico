import { buildRestaurantShareText } from "@/services/share/buildRestaurantShareText";
import { parseSharedText } from "./sharedTextParse";

describe("parseSharedText", () => {
  it("parses the Tabelog copy/share block", () => {
    const text = [
      "おだしKOISHIKAWA",
      "050-5592-4993",
      "東京都文京区小石川5-5-1 内田ビル B1F",
      "https://tabelog.com/tokyo/A1323/A132302/13290061/",
    ].join("\n");

    expect(parseSharedText(text)).toEqual({
      name: "おだしKOISHIKAWA",
      phone: "050-5592-4993",
      address: "東京都文京区小石川5-5-1 内田ビル B1F",
      url: "https://tabelog.com/tokyo/A1323/A132302/13290061/",
    });
  });

  it("tolerates a different line order", () => {
    const text = [
      "https://tabelog.com/tokyo/A1323/A132302/13290061/",
      "東京都文京区小石川5-5-1",
      "焼鳥 とり源",
      "03-1234-5678",
    ].join("\n");
    const parsed = parseSharedText(text);
    expect(parsed.name).toBe("焼鳥 とり源");
    expect(parsed.phone).toBe("03-1234-5678");
    expect(parsed.address).toBe("東京都文京区小石川5-5-1");
    expect(parsed.url).toBe("https://tabelog.com/tokyo/A1323/A132302/13290061/");
  });

  it("returns only the url when that is all there is", () => {
    expect(parseSharedText("https://tabelog.com/x/")).toEqual({
      name: undefined,
      phone: undefined,
      address: undefined,
      url: "https://tabelog.com/x/",
    });
  });

  it("uses the non-url line as the name", () => {
    const parsed = parseSharedText("鮨 さいとう\nhttps://tabelog.com/y/");
    expect(parsed.name).toBe("鮨 さいとう");
    expect(parsed.url).toBe("https://tabelog.com/y/");
  });

  it("returns empty for blank input", () => {
    expect(parseSharedText("")).toEqual({
      name: undefined,
      phone: undefined,
      address: undefined,
      url: undefined,
    });
  });

  describe("nomiico の共有文", () => {
    const item = (name: string) => ({
      id: name,
      name,
      area: "新宿",
      budget: "〜3,000円",
      mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`,
    });

    it.each(["ここどう？", "ここに決まったよ", "金曜ここ行こう！", ""])(
      "冒頭の文「%s」を店名にしない",
      (intro) => {
        const text = buildRestaurantShareText([item("とり吉")], { intro, signature: true });
        expect(parseSharedText(text)).toMatchObject({ name: "とり吉", url: item("とり吉").mapUrl });
      },
    );

    it("署名を外した既定の文面でも店名を取り違えない", () => {
      const text = buildRestaurantShareText([item("とり吉")], { intro: "ここどう？", signature: false });
      expect(parseSharedText(text).name).toBe("とり吉");
    });

    it("複数の候補では最初の店を番号なしで読む", () => {
      const text = buildRestaurantShareText([item("とり吉"), item("焼肉まるい")], {
        intro: "今度このへんどう？",
        signature: true,
      });
      expect(parseSharedText(text)).toMatchObject({ name: "とり吉", url: item("とり吉").mapUrl });
    });
  });
});
