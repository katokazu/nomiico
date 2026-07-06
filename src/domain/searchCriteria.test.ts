import type { Area, Genre, Tag } from "./models";
import {
  criteriaKey,
  describeCriteria,
  isEmptyCriteria,
  normalizeCriteria,
} from "./searchCriteria";

describe("searchCriteria", () => {
  it("normalizes empty strings, blank names and empty arrays away", () => {
    expect(normalizeCriteria({ nameQuery: "  ", areaIds: [], tagIds: [] })).toEqual({});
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

  it("normalizes areaIds/genreIds by dedupe+sort and drops empties", () => {
    const normalized = normalizeCriteria({ areaIds: ["b", "a", "a"], genreIds: [] });
    expect(normalized.areaIds).toEqual(["a", "b"]);
    expect(normalized.genreIds).toBeUndefined();
  });

  it("produces the same key regardless of tagIds order", () => {
    expect(criteriaKey({ genreIds: ["焼肉"], tagIds: ["b", "a"] })).toBe(
      criteriaKey({ tagIds: ["a", "b"], genreIds: ["焼肉"] }),
    );
    expect(criteriaKey({ genreIds: ["焼肉"] })).not.toBe(criteriaKey({ genreIds: ["寿司"] }));
  });

  it("describes criteria with tag/genre/area names and budget labels", () => {
    const tags: Tag[] = [
      { id: "t1", name: "デート", category: "situation", isSystem: true },
    ];
    const genres: Genre[] = [{ id: "g1", name: "焼鳥", isSystem: true }];
    const areas: Area[] = [{ id: "a1", name: "渋谷", isSystem: true }];
    expect(
      describeCriteria(
        {
          nameQuery: "とり",
          genreIds: ["g1", "gone"],
          areaIds: ["a1"],
          tagIds: ["t1", "gone"],
          budgetMax: 3000,
          excludeVisited: true,
        },
        { tags, genres, areas },
      ),
    ).toBe("「とり」 / 焼鳥 / 渋谷 / デート / 〜3,000円 / 訪問済みを除く");
    expect(describeCriteria({ visitedOnly: true }, { tags: [], genres: [], areas: [] })).toBe(
      "訪問済みのみ",
    );
    expect(describeCriteria({}, { tags: [], genres: [], areas: [] })).toBe("条件なし");
  });

  it("skips an areaId that no longer resolves to a name", () => {
    const areas: Area[] = [{ id: "a1", name: "渋谷", isSystem: true }];
    expect(
      describeCriteria({ areaIds: ["a1", "gone"] }, { tags: [], genres: [], areas }),
    ).toBe("渋谷");
  });
});
