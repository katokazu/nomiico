import {
  criteriaUses,
  listCriteriaParts,
  mapCriteriaLabels,
  replaceCriteriaLabel,
  suggestRelaxations,
} from "./criteriaParts";
import { normalizeCandidateFilter } from "./candidateFilterCriteria";
import { criteriaKey, normalizeCriteria } from "./searchCriteria";

const lookups = {
  tags: [
    { id: "t1", name: "一人向け" },
    { id: "t2", name: "個室" },
  ],
  genres: [{ id: "g1", name: "居酒屋" }],
  areas: [],
  pins: [{ id: "p1", name: "今週行く" }],
};

describe("条件の断片 (UX05・UX06・PIN03)", () => {
  it("除外・一致方法・ピンを言葉で示し、1つだけ外せる", () => {
    const criteria = {
      tagIds: ["t1", "t2"],
      tagMatch: "all" as const,
      excludeGenreIds: ["g1"],
      pinIds: ["p1", "normal"],
    };
    const parts = listCriteriaParts(criteria, lookups);
    expect(parts.map((part) => part.label)).toEqual([
      "一人向け",
      "個室",
      "タグはすべて一致",
      "除外「居酒屋」",
      "ピン「今週行く」",
      "ピン「通常ピン」",
    ]);
    expect(parts[3].removed).toEqual({ ...criteria, excludeGenreIds: undefined });
    expect(parts[2].removed.tagMatch).toBeUndefined();
  });

  it("消えた参照に印を付け、一覧の読み込み前は消えたと決めつけない", () => {
    expect(listCriteriaParts({ excludeTagIds: ["x"] }, lookups)[0].missing).toBe(true);
    expect(listCriteriaParts({ excludeTagIds: ["x"] }, {})[0].missing).toBeUndefined();
  });

  it("新しい条件を使わなければ、保存済みの条件のキーは変わらない", () => {
    expect(criteriaKey({ tagIds: ["b", "a"], favoriteOnly: true })).toBe(
      '{"tagIds":["a","b"],"favoriteOnly":true}',
    );
    const next = { tagIds: ["a"], tagMatch: "all" as const, excludeTagIds: ["b", "b"], pinIds: [] };
    expect(normalizeCriteria(next)).toEqual({ tagIds: ["a"], excludeTagIds: ["b"] });
    expect(normalizeCandidateFilter(next)).toEqual({ tagIds: ["a"], excludeTagIds: ["b"] });
  });
});

it("0件のとき、1条件ずつ外して件数の多い順に提案する (QUICK06)", async () => {
  const counts: Record<string, number> = { areaIds: 4, budgetMax: 9 };
  const suggestions = await suggestRelaxations(
    { areaIds: ["a"], budgetMax: 3000, excludeUnknownBudget: true, favoriteOnly: true },
    async (criteria) => {
      const removed = ["areaIds", "budgetMax", "favoriteOnly"].find((key) => !(key in criteria));
      return counts[removed!] ?? 0;
    },
  );
  expect(suggestions.map(({ label, count }) => [label, count])).toEqual([
    ["予算", 9],
    ["エリア", 4],
  ]);
  expect(suggestions[0].next).toEqual({ areaIds: ["a"], favoriteOnly: true });
});

describe("参照の付け替え (UX07)", () => {
  it("統合先へ重複なく付け替え、含むと除外がぶつかったら知らせる", () => {
    expect(replaceCriteriaLabel({ tagIds: ["a", "b"], tagMatch: "all" }, "tag", "a", "b")).toEqual({
      criteria: { tagIds: ["b"] },
      conflict: false,
    });
    expect(
      replaceCriteriaLabel({ genreIds: ["a"], excludeGenreIds: ["b"] }, "genre", "a", "b").conflict,
    ).toBe(true);
    expect(criteriaUses({ excludeTagIds: ["a"] }, "tag", "a")).toBe(true);
    expect(criteriaUses({ excludeTagIds: ["a"] }, "genre", "a")).toBe(false);
  });

  it("復元で対応の無い参照は残し、要修正として見つけられるようにする", () => {
    const mapped = mapCriteriaLabels({ tagIds: ["old", "lost"], pinIds: ["normal"] }, (_k, id) =>
      id === "old" ? "new" : undefined,
    );
    expect(mapped).toEqual({ tagIds: ["new", "lost"], pinIds: ["normal"] });
  });
});
