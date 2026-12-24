import { isPinActive, isReleasedByVisit, resolvePinRelease } from "./pins";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe("resolvePinRelease", () => {
  it("明日は翌日の始まり。深夜でも年末でも同じ", () => {
    expect(resolvePinRelease("tomorrow", at(2026, 12, 31, 23, 59)).expiresAt).toBe(
      at(2027, 1, 1).toISOString(),
    );
  });

  it("今週末は日曜が終わった月曜の始まり", () => {
    // 2026-12-24 は木曜、27 は日曜、28 は月曜。
    for (const day of [24, 26, 27]) {
      expect(resolvePinRelease("weekend", at(2026, 12, day, 20)).expiresAt).toBe(
        at(2026, 12, 28).toISOString(),
      );
    }
    expect(resolvePinRelease("weekend", at(2026, 12, 28)).expiresAt).toBe(
      at(2027, 1, 4).toISOString(),
    );
  });

  it("1週間後・1か月後は同じ時刻。該当日がない月は月末", () => {
    expect(resolvePinRelease("week", at(2026, 12, 28, 21, 5)).expiresAt).toBe(
      at(2027, 1, 4, 21, 5).toISOString(),
    );
    expect(resolvePinRelease("month", at(2027, 1, 31, 9)).expiresAt).toBe(
      at(2027, 2, 28, 9).toISOString(),
    );
    expect(resolvePinRelease("month", at(2028, 1, 31, 9)).expiresAt).toBe(
      at(2028, 2, 29, 9).toISOString(),
    );
    expect(resolvePinRelease("month", at(2026, 12, 15, 9)).expiresAt).toBe(
      at(2027, 1, 15, 9).toISOString(),
    );
  });

  it("指定日はその日いっぱい残し、手動と訪問は日時を持たない", () => {
    expect(resolvePinRelease("date", at(2026, 12, 1), at(2026, 12, 31, 12)).expiresAt).toBe(
      at(2027, 1, 1).toISOString(),
    );
    expect(resolvePinRelease("manual", at(2026, 12, 1))).toEqual({ kind: "manual" });
    expect(resolvePinRelease("visit", at(2026, 12, 1))).toEqual({ kind: "visit" });
  });
});

it("期限と同時刻から外れた扱いにする", () => {
  const now = "2026-12-24T00:00:00.000Z";
  expect(isPinActive(undefined, now)).toBe(true);
  expect(isPinActive("2026-12-24T00:00:00.001Z", now)).toBe(true);
  expect(isPinActive(now, now)).toBe(false);
});

it("付けた日以降の訪問だけで外れる", () => {
  const pinned = at(2026, 12, 24, 20).toISOString();
  expect(isReleasedByVisit(pinned, at(2026, 12, 23, 23).toISOString())).toBe(false);
  // 記録は現地の正午で持つので、同じ日なら付けた時刻より前でも外す。
  expect(isReleasedByVisit(pinned, at(2026, 12, 24, 12).toISOString())).toBe(true);
});
