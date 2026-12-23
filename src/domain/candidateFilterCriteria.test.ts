import type { Area, Genre, Tag } from "./models";
import {
  candidateFilterKey,
  describeCandidateFilter,
  isEmptyCandidateFilter,
  normalizeCandidateFilter,
  parseCandidateFilterParam,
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

  it("parses a filter route param and falls back to no condition on bad input", () => {
    expect(parseCandidateFilterParam(JSON.stringify({ excludeVisited: true }))).toEqual({
      excludeVisited: true,
    });
    // 未知のキーはnormalizeが落とすため、そのまま条件として渡らない。
    expect(parseCandidateFilterParam(JSON.stringify({ unknown: "x" }))).toEqual({});
    expect(parseCandidateFilterParam(undefined)).toEqual({});
    expect(parseCandidateFilterParam("{壊れたJSON")).toEqual({});
    expect(parseCandidateFilterParam(JSON.stringify(["a"]))).toEqual({});
    expect(parseCandidateFilterParam("null")).toEqual({});
  });

  it("normalizes areaIds/genreIds by dedupe+sort and drops empties", () => {
    const normalized = normalizeCandidateFilter({ areaIds: ["b", "a", "a"], genreIds: [] });
    expect(normalized.areaIds).toEqual(["a", "b"]);
    expect(normalized.genreIds).toBeUndefined();
  });

  it("produces the same key regardless of tagIds order", () => {
    expect(candidateFilterKey({ genreIds: ["焼肉"], tagIds: ["b", "a"] })).toBe(
      candidateFilterKey({ tagIds: ["a", "b"], genreIds: ["焼肉"] }),
    );
    expect(candidateFilterKey({ genreIds: ["焼肉"] })).not.toBe(
      candidateFilterKey({ genreIds: ["寿司"] }),
    );
  });

  it("describes visited filters with user-facing labels", () => {
    const tags: Tag[] = [{ id: "t1", name: "デート", category: "situation", isSystem: true }];
    const genres: Genre[] = [{ id: "g1", name: "焼肉", isSystem: true }];
    const areas: Area[] = [{ id: "a1", name: "渋谷", isSystem: true }];

    expect(
      describeCandidateFilter(
        { tagIds: ["t1"], genreIds: ["g1"], areaIds: ["a1"], excludeVisited: true },
        { tags, genres, areas },
      ),
    ).toBe("焼肉 / 渋谷 / デート / 訪問済みを除く");
    expect(
      describeCandidateFilter({ visitedOnly: true }, { tags, genres, areas }),
    ).toBe("訪問済みのみ");
    expect(describeCandidateFilter({}, { tags: [], genres: [], areas: [] })).toBe("条件なし");
  });

  it("予算未設定を除く・最近行った店を除くは、意味のある組み合わせだけ残す (G9・G10)", () => {
    expect(normalizeCandidateFilter({ excludeUnknownBudget: true })).toEqual({});
    expect(normalizeCandidateFilter({ budgetMax: 3000, excludeUnknownBudget: true })).toEqual({
      budgetMax: 3000,
      excludeUnknownBudget: true,
    });
    expect(normalizeCandidateFilter({ recentVisitDays: 30 })).toEqual({ recentVisitDays: 30 });
    expect(normalizeCandidateFilter({ recentVisitDays: 5 })).toEqual({});
    expect(normalizeCandidateFilter({ recentVisitDays: 30, excludeVisited: true })).toEqual({
      excludeVisited: true,
    });
    expect(
      describeCandidateFilter(
        { budgetMax: 3000, excludeUnknownBudget: true, recentVisitDays: 7 },
        { tags: [], genres: [], areas: [] },
      ),
    ).toBe("〜3,000円 / 予算未設定を除く / 7日以内に行った店を除く");
  });
});
