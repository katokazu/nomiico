import { parseRestaurantOcr } from "./parseRestaurantOcr";

const lines = (...texts: string[]) => texts.map((text) => ({ text }));

describe("parseRestaurantOcr", () => {
  const sample = ["12:34", "フォロー", "炭火焼鳥 とり吉", "東京都新宿区西新宿1-2-3", "03-1234-5678", "営業時間 17:00〜"];

  it("画面の部品・電話・営業時間を外し、店名と住所を区別する(行順によらない)", () => {
    for (const input of [sample, [...sample].reverse()]) {
      const result = parseRestaurantOcr(lines(...input));
      expect(result.names).toEqual(["炭火焼鳥 とり吉"]);
      expect(result.addresses).toEqual(["東京都新宿区西新宿1-2-3"]);
      expect(result.autoName).toBe("炭火焼鳥 とり吉");
      expect(result.autoAddress).toBe("東京都新宿区西新宿1-2-3");
      expect(result.lines).toHaveLength(6);
    }
  });

  it("時刻・電池・価格・評価点・SNSの表示だけなら候補なし", () => {
    const result = parseRestaurantOcr(
      lines("9:41", "87%", "¥3,000〜¥3,999", "3.58", "★★★☆☆ 4.2", "いいね!1,234件", "1,234 likes", "シェア", "2時間前", "#渋谷グルメ", "@nomiico", "…", "口コミ 128件", "https://tabelog.com/x", "tabelog.com"),
    );
    expect(result.names).toEqual([]);
    expect(result.autoName).toBeUndefined();
  });

  it("候補が競合するときは仮入力せず、文字の大きさがはっきり違えば大きい方を採る", () => {
    const flat = parseRestaurantOcr([
      { text: "餃子酒場 もも", y: 10, height: 20 },
      { text: "焼肉 ほむら", y: 50, height: 20 },
    ]);
    expect(flat.names).toHaveLength(2);
    expect(flat.autoName).toBeUndefined();
    const sized = parseRestaurantOcr([
      { text: "渋谷の名店まとめ", y: 10, height: 18 },
      { text: "焼肉 ほむら", y: 50, height: 44 },
    ]);
    expect(sized.names[0]).toBe("焼肉 ほむら");
    expect(sized.autoName).toBe("焼肉 ほむら");
  });

  it("住所が複数あれば別の店と組み合わせないよう、どちらも仮入力しない", () => {
    const result = parseRestaurantOcr(lines("とり吉", "東京都新宿区西新宿1-2-3", "大阪府大阪市北区梅田1-1"));
    expect(result.addresses).toHaveLength(2);
    expect(result.autoName).toBeUndefined();
    expect(result.autoAddress).toBeUndefined();
  });

  it("空・ラベル付き・郵便番号付きの行を扱う", () => {
    expect(parseRestaurantOcr([])).toMatchObject({ names: [], addresses: [], lines: [] });
    const result = parseRestaurantOcr(lines(" ", "住所：〒160-0023 東京都新宿区西新宿1-2-3", "TEL 03-1234-5678", "珈 琲 館"));
    expect(result.addresses).toEqual(["東京都新宿区西新宿1-2-3"]);
    expect(result.names).toEqual(["珈琲館"]);
  });
});
