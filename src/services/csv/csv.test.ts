import { parseCsvRows, parseCsvWithHeader, stripBom, toCsv } from "./csv";
import { buildRestaurantsCsv } from "./exportCsv";
import type { Restaurant } from "@/domain/models";

describe("parseCsvRows", () => {
  it("parses simple rows", () => {
    expect(parseCsvRows("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas, newlines and escaped quotes", () => {
    const text = 'Title,Note\n"焼鳥, や","改行\nあり ""引用"" 込み"';
    expect(parseCsvRows(text)).toEqual([
      ["Title", "Note"],
      ["焼鳥, や", '改行\nあり "引用" 込み'],
    ]);
  });

  it("strips BOM and tolerates CRLF", () => {
    const text = "﻿a,b\r\n1,2\r\n";
    expect(parseCsvRows(text)).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("drops fully empty lines", () => {
    expect(parseCsvRows("a,b\n\n1,2\n,")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("parseCsvWithHeader", () => {
  it("maps rows by header, padding missing columns", () => {
    const { headers, rows } = parseCsvWithHeader("Title,URL,Note\n店,https://x.test,memo\n店2");
    expect(headers).toEqual(["Title", "URL", "Note"]);
    expect(rows[0]).toEqual({ Title: "店", URL: "https://x.test", Note: "memo" });
    expect(rows[1]).toEqual({ Title: "店2", URL: "", Note: "" });
  });
});

describe("stripBom", () => {
  it("removes a leading BOM only", () => {
    expect(stripBom("﻿hi")).toBe("hi");
    expect(stripBom("hi")).toBe("hi");
  });
});

describe("toCsv", () => {
  it("quotes cells that need it and round-trips", () => {
    const csv = toCsv(["a", "b"], [["x,y", 'z"q']], { bom: false });
    expect(csv).toBe('a,b\r\n"x,y","z""q"');
    const parsed = parseCsvRows(csv);
    expect(parsed[1]).toEqual(["x,y", 'z"q']);
  });

  it("prepends a BOM by default", () => {
    expect(toCsv(["a"], [["1"]]).charCodeAt(0)).toBe(0xfeff);
  });
});

describe("buildRestaurantsCsv", () => {
  it("joins multi-values with pipe and encodes booleans", () => {
    const restaurant = {
      id: "r1",
      name: "焼鳥や",
      sourceUrl: "https://tabelog.com/x",
      extraUrls: ["https://insta.test/a"],
      sourceType: "tabelog",
      desireLevel: 4,
      favorite: true,
      personalRating: 5,
      hallOfFame: true,
      visited: true,
      visitCount: 2,
      archived: false,
      genres: [{ id: "g1", name: "焼鳥", isSystem: false }],
      areas: [{ id: "a1", name: "渋谷", isSystem: false }],
      tags: [{ id: "t1", name: "友人", category: "situation", isSystem: true }],
      lists: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    } as Restaurant;

    const csv = buildRestaurantsCsv([restaurant]);
    const { headers, rows } = parseCsvWithHeader(csv);
    expect(headers[0]).toBe("name");
    expect(rows[0].name).toBe("焼鳥や");
    expect(rows[0].genres).toBe("焼鳥");
    expect(rows[0].hall_of_fame).toBe("1");
    expect(rows[0].visited).toBe("1");
    expect(rows[0].archived).toBe("0");
  });
});
