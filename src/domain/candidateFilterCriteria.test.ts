import type { Tag } from "./models";
import {
  candidateFilterKey,
  describeCandidateFilter,
  isEmptyCandidateFilter,
  normalizeCandidateFilter,
} from "./candidateFilterCriteria";

describe("candidateFilterCriteria", () => {
  it("normalizes mutually exclusive visited filters", () => {
    expect(normalizeCandidateFilter({ excludeVisited: true })).toEqual({
      excludeVisited: true,
    });
    expect(normalizeCandidateFilter({ visitedOnly: true })).toEqual({
      visitedOnly: true,
    });
    expect(normalizeCandidateFilter({ excludeVisited: true, visitedOnly: true })).toEqual({
      visitedOnly: true,
    });
    expect(isEmptyCandidateFilter({ excludeVisited: false, visitedOnly: false })).toBe(true);
  });

  it("produces the same key regardless of tagIds order", () => {
    expect(candidateFilterKey({ genre: "焼肉", tagIds: ["b", "a"] })).toBe(
      candidateFilterKey({ tagIds: ["a", "b"], genre: "焼肉" }),
    );
    expect(candidateFilterKey({ genre: "焼肉" })).not.toBe(
      candidateFilterKey({ genre: "寿司" }),
    );
  });

  it("describes visited filters with user-facing labels", () => {
    const tags: Tag[] = [{ id: "t1", name: "デート", category: "situation", isSystem: true }];

    expect(describeCandidateFilter({ tagIds: ["t1"], excludeVisited: true }, tags)).toBe(
      "デート / 訪問済みを除く",
    );
    expect(describeCandidateFilter({ visitedOnly: true }, tags)).toBe("訪問済みのみ");
    expect(describeCandidateFilter({}, [])).toBe("条件なし");
  });
});
