import { checkBackupCsv } from "./checkCsv";

const HEADER = "name,source_url,personal_rating,memo";

describe("軽量CSVの検証 (SAFE02)", () => {
  it("正しいCSVと、列の足りない古いCSVを読める", () => {
    expect(checkBackupCsv(`${HEADER}\n店,,3,"改行\nあり"`)).toEqual({ ok: true, unevenRows: 0 });
    expect(checkBackupCsv(`${HEADER}\n店,,3`)).toEqual({ ok: true, unevenRows: 1 });
  });

  it("途中で切れた・空・別形式・列名の重複を分ける", () => {
    expect(checkBackupCsv(`${HEADER}\n店,,3,"途中で`)).toEqual({ ok: false, error: "truncated" });
    expect(checkBackupCsv("")).toEqual({ ok: false, error: "empty" });
    expect(checkBackupCsv(HEADER)).toEqual({ ok: false, error: "empty" });
    expect(checkBackupCsv("Title,URL\na,b")).toEqual({ ok: false, error: "not-backup" });
    expect(checkBackupCsv(`${HEADER},memo\na,b,1,c,d`)).toEqual({
      ok: false,
      error: "duplicate-header",
    });
  });
});
