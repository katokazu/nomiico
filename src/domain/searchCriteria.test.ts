import type { Tag } from "./models";
import {
  criteriaKey,
  describeCriteria,
  isEmptyCriteria,
  normalizeCriteria,
} from "./searchCriteria";

describe("searchCriteria", () => {
  it("normalizes empty strings, blank names and empty arrays away", () => {
    expect(normalizeCriteria({ nameQuery: "  ", area: "", tagIds: [] })).toEqual({});
    expect(isEmptyCriteria({ nameQuery: " " })).toBe(true);
    expect(isEmptyCriteria({ hallOfFameOnly: true })).toBe(false);
  });

  it("normalizes mutually exclusive visited filters", () => {
    expect(normalizeCriteria({ excludeVisited: true })).toEqual({ excludeVisited: true });
    expect(normalizeCriteria({ visitedOnly: true })).toEqual({ visitedOnly: true });
    expect(normalizeCriteria({ excludeVisited: true, visitedOnly: true })).toEqual({
      visitedOnly: true,
    });
  });

  it("produces the same key regardless of tagIds order", () => {
    expect(criteriaKey({ genre: "焼肉", tagIds: ["b", "a"] })).toBe(
      criteriaKey({ tagIds: ["a", "b"], genre: "焼肉" }),
    );
    expect(criteriaKey({ genre: "焼肉" })).not.toBe(criteriaKey({ genre: "寿司" }));
  });

  it("describes criteria with tag names and budget labels", () => {
    const tags: Tag[] = [
      { id: "t1", name: "デート", category: "situation", isSystem: true },
    ];
    expect(
      describeCriteria(
        {
          nameQuery: "とり",
          genre: "焼鳥",
          tagIds: ["t1", "gone"],
          budgetMax: 3000,
          excludeVisited: true,
        },
        tags,
      ),
    ).toBe("「とり」 / 焼鳥 / デート / 〜3,000円 / 訪問済みを除く");
    expect(describeCriteria({ visitedOnly: true }, [])).toBe("訪問済みのみ");
    expect(describeCriteria({}, [])).toBe("条件なし");
  });
});
