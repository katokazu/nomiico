import { calendarDaysSince, relativeDateTime, sinceLastVisitLabel } from "./dateLabels";

describe("dateLabels (C5)", () => {
  const now = new Date(2026, 4, 10, 0, 5);
  it("端末の暦日で数える", () => {
    expect(calendarDaysSince(new Date(2026, 4, 9, 23, 59).toISOString(), now)).toBe(1);
    expect(sinceLastVisitLabel(new Date(2026, 4, 10, 0, 1).toISOString(), now)).toBe("前回は今日");
    expect(sinceLastVisitLabel(new Date(2026, 0, 2, 12).toISOString(), now)).toBe("前回から128日");
    expect(sinceLastVisitLabel(undefined, now)).toBeUndefined();
    expect(sinceLastVisitLabel("不明", now)).toBeUndefined();
    expect(relativeDateTime(new Date(2026, 4, 9, 18, 5).toISOString(), now)).toBe("昨日 18:05");
    expect(relativeDateTime(new Date(2026, 4, 7, 18, 5).toISOString(), now)).toBe("2026/5/7（3日前）");
    expect(relativeDateTime("不明", now)).toBe("日付未設定");
  });
});
