import type { Restaurant, Tag } from "./models";
import { buildSuggestionReasons, scoreCandidates } from "./scoring";

function makeRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: "r1",
    name: "テスト店",
    sourceType: "manual",
    desireLevel: 3,
    favorite: false,
    personalRating: 0,
    hallOfFame: false,
    visited: false,
    visitCount: 0,
    archived: false,
    tags: [],
    genres: [],
    areas: [],
    lists: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTag(id: string): Tag {
  return { id, name: id, category: "situation", isSystem: true };
}

const NOW = new Date("2026-05-31T00:00:00.000Z"); // createdAtから150日後

describe("buildSuggestionReasons", () => {
  it("寄与の大きい順に上位3件まで理由を返す", () => {
    // desire(0.3*1) > age(0.25*150/180) > unseen(0.2*1) > novelty(0.1*1)
    const restaurant = makeRestaurant({ desireLevel: 5 });
    const [scored] = scoreCandidates([restaurant], { now: NOW });

    expect(buildSuggestionReasons(scored, NOW)).toEqual([
      "行きたい度が高い候補です",
      "保存してから150日経っています",
      "まだ提案に出ていない候補です",
    ]);
  });

  it("しきい値未満の要素は理由に含めない", () => {
    // 保存直後・行きたい度3・当日提案済み・訪問済み → 該当理由なし
    const restaurant = makeRestaurant({
      createdAt: NOW.toISOString(),
      lastSuggestedAt: NOW.toISOString(),
      visited: true,
      visitCount: 1,
    });
    const [scored] = scoreCandidates([restaurant], { now: NOW });

    expect(buildSuggestionReasons(scored, NOW)).toEqual([]);
  });

  it("選択タグと一致する場合は文脈一致を理由に含める", () => {
    const tag = makeTag("t-friends");
    const restaurant = makeRestaurant({
      createdAt: NOW.toISOString(),
      lastSuggestedAt: NOW.toISOString(),
      visited: true,
      visitCount: 1,
      tags: [tag],
    });
    const [scored] = scoreCandidates([restaurant], { now: NOW, selectedTagIds: [tag.id] });

    expect(buildSuggestionReasons(scored, NOW)).toEqual(["選んだ条件に合っています"]);
  });

  it("提案済みでも一定期間空いていれば「しばらく出ていない」を返す", () => {
    const restaurant = makeRestaurant({
      createdAt: NOW.toISOString(),
      lastSuggestedAt: "2026-05-01T00:00:00.000Z", // 30日前 → f_unseen=1
      visited: true,
      visitCount: 1,
    });
    const [scored] = scoreCandidates([restaurant], { now: NOW });

    expect(buildSuggestionReasons(scored, NOW)).toEqual(["しばらく提案に出ていません"]);
  });
});
