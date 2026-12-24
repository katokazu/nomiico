import { canHideHomeSection, DEFAULT_HOME_LAYOUT, resolveHomeLayout } from "./homeLayout";
import {
  describeSmartCriteria,
  parseSmartRule,
  serializeSmartRule,
  smartCriteriaConflict,
} from "./smartList";
import { parseShortcuts, toCandidateFilter, toSearchCriteria } from "./shortcuts";

describe("ホームの配置 (PLUS02)", () => {
  it("未設定はこれまでの見え方で、消えた項目は捨て、増えた項目は標準の位置に入る", () => {
    expect(resolveHomeLayout(undefined)).toBe(DEFAULT_HOME_LAYOUT);
    const layout = resolveHomeLayout([
      { id: "modes", visible: true },
      { id: "gone", visible: true },
      null,
      { id: "modes", visible: false },
      { id: "today", visible: false },
    ]);
    expect(layout).toHaveLength(DEFAULT_HOME_LAYOUT.length);
    expect(layout[0]).toEqual({ id: "modes", visible: true });
    expect(new Set(layout.map(({ id }) => id)).size).toBe(layout.length);
  });

  it("決定の入口は必ず1つ残る", () => {
    const hidden = DEFAULT_HOME_LAYOUT.map((section) => ({ ...section, visible: false }));
    expect(resolveHomeLayout(hidden).filter(({ visible }) => visible)).toEqual([
      { id: "modes", visible: true },
    ]);
    expect(canHideHomeSection(DEFAULT_HOME_LAYOUT, "today")).toBe(true);
    const onlyModes = resolveHomeLayout(hidden);
    expect(canHideHomeSection(onlyModes, "modes")).toBe(false);
    expect(canHideHomeSection(onlyModes, "pinned")).toBe(true);
  });
});

describe("ショートカットの条件", () => {
  it("探すと決定モードの条件を行き来しても意味が変わらない", () => {
    const filter = { hallOfFame: true, recentVisitDays: 30, budgetMax: 4000, excludeUnknownBudget: true };
    expect(toCandidateFilter(toSearchCriteria(filter))).toEqual(filter);
    expect(toCandidateFilter({ nameQuery: "とり", favoriteOnly: true })).toEqual({
      favoriteOnly: true,
    });
  });

  it("読めないものは捨て、件数は範囲に収める", () => {
    const base = { id: "a", version: 1, name: "x", criteria: {} };
    expect(
      parseShortcuts([
        { ...base, target: "gacha", draw: { count: 99, method: "???" } },
        { ...base, target: "list", draw: { count: 1 } },
        { ...base, version: 2 },
        { ...base, name: " " },
        null,
      ]),
    ).toEqual([
      { ...base, target: "gacha", draw: { count: 5, method: "standard" } },
      { ...base, target: "list" },
    ]);
    expect(parseShortcuts("x")).toEqual([]);
  });
});

describe("スマートリストの条件", () => {
  it("保存して読み直しても同じで、読めない版は止める", () => {
    const criteria = { excludeVisited: true, savedDaysMin: 90, nameQuery: " とり " };
    expect(parseSmartRule(serializeSmartRule(criteria)).criteria).toEqual({
      ...criteria,
      nameQuery: "とり",
    });
    for (const text of ["", "null", "{}", '{"version":2,"criteria":{}}']) {
      expect(parseSmartRule(text).unreadable).toBe(true);
    }
    expect(describeSmartCriteria(criteria, {})).toBe(
      "「とり」 / 訪問済みを除く / 保存してから90日以上",
    );
  });

  it("同時に満たせない組み合わせを知らせる", () => {
    expect(smartCriteriaConflict({ excludeVisited: true, lastVisitDaysMin: 30 })).toBeDefined();
    expect(smartCriteriaConflict({ savedThisMonth: true, savedDaysMin: 90 })).toBeDefined();
    expect(smartCriteriaConflict({ lastVisitDaysMin: 30 })).toBeUndefined();
  });
});
