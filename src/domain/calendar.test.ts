import { addDays, buildMonthGrid, monthRange, parseLocalDate, toLocalDate } from "./calendar";

describe("calendar", () => {
  it("月をまたぐ昨日と、うるう日を正しく数える", () => {
    expect(toLocalDate(addDays(new Date(2028, 2, 1, 0, 5), -1))).toBe("2028-02-29");
    expect(toLocalDate(addDays(new Date(2026, 0, 1, 23, 59), -1))).toBe("2025-12-31");
  });

  it("存在しない日付や形の違う値は受け付けない", () => {
    expect(parseLocalDate("2026-02-30")).toBeNull();
    expect(parseLocalDate("2026/02/03")).toBeNull();
    expect(toLocalDate(parseLocalDate("2026-02-03")!)).toBe("2026-02-03");
  });

  it("月のグリッドは7日ずつで、その月の日を漏れなく並べる", () => {
    const grid = buildMonthGrid(2026, 1);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid.flat().filter((day) => day !== null)).toHaveLength(28);
    expect(grid[0][new Date(2026, 1, 1).getDay()]).toBe(1);
  });

  it("12月の範囲は翌年1月の始まりまで", () => {
    const { from, to } = monthRange(2026, 11);
    expect(toLocalDate(new Date(from))).toBe("2026-12-01");
    expect(toLocalDate(new Date(to))).toBe("2027-01-01");
  });
});
