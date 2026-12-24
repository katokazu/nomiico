import { weightedRandomPickMany } from "./decisionEngine";
import {
  applyDrawMethod,
  buildDrawReasons,
  drawBoost,
  drawMethodConflict,
  noBoostNote,
  resolveDraw,
  type DrawMethod,
} from "./drawMethod";
import type { Restaurant } from "./models";
import type { ScoredRestaurant } from "./scoring";

const NOW = new Date(2026, 6, 31, 0, 30);
/** 現地の暦日で days 日前の 23:59。24時間で数えていないことも確かめる。 */
const daysAgo = (days: number) => new Date(2026, 6, 31 - days, 23, 59).toISOString();

function scored(id: string, patch: Partial<Restaurant> = {}, score = 10): ScoredRestaurant {
  return {
    restaurant: { id, tags: [], createdAt: daysAgo(400), visited: false, ...patch } as Restaurant,
    score,
    contributions: { desire: 1, age: 0, unseen: 1, context: 0, novelty: 1 },
  };
}
const boost = (method: DrawMethod, patch: Partial<Restaurant>) =>
  drawBoost(scored("a", patch).restaurant, method, NOW);

describe("drawMethod", () => {
  it.each([
    [0, 3],
    [7, 3],
    [8, 2],
    [30, 2],
    [31, 1],
  ])("新規開拓は保存から%i日で%i倍", (days, times) => {
    expect(boost("newcomer", { createdAt: daysAgo(days) })).toBe(times);
  });

  it.each([
    [29, 1],
    [30, 2],
    [89, 2],
    [90, 3],
  ])("久しぶりは最終訪問から%i日で%i倍", (days, times) => {
    expect(boost("longAgo", { visited: true, lastVisitedAt: daysAgo(days) })).toBe(times);
  });

  it("未訪問や日付の分からない店を、久しぶり・新しい店とみなさない", () => {
    expect(boost("longAgo", { visited: false })).toBe(1);
    expect(boost("longAgo", { visited: true, lastVisitedAt: "不明" })).toBe(1);
    expect(boost("newcomer", { createdAt: "不明" })).toBe(1);
    expect(boost("unvisited", { visited: true })).toBe(1);
    expect(boost("unvisited", { visited: false })).toBe(2);
  });

  it("完全ランダムは、評価の低い末尾の店も同じ確率で引く", () => {
    const items = Array.from({ length: 600 }, (_, index) => scored(`s${index}`, {}, 600 - index));
    const pool = applyDrawMethod(items, "uniform", NOW);
    const at = (value: number) => weightedRandomPickMany(pool, 1, () => value)[0].restaurant.id;
    expect(at(0.9999)).toBe("s599");
    // 区間の中央の乱数なら、必ずその順番の店になる = 幅がすべて等しい。
    expect(items.every((_, index) => at((index + 0.5) / 600) === `s${index}`)).toBe(true);
  });

  it("標準の重みに倍率を掛け、標準そのものは変えない", () => {
    const items = [scored("new", { visited: false }, 10), scored("old", { visited: true }, 30)];
    expect(applyDrawMethod(items, "unvisited", NOW).map((item) => item.weight)).toEqual([20, 30]);
    expect(applyDrawMethod(items, "standard", NOW)).toBe(items);
  });

  it("以前の1件/3件の指定を、標準の方式で引き継ぐ", () => {
    expect(resolveDraw({ drawMode: "single" })).toEqual({ count: 1, method: "standard" });
    expect(resolveDraw({ drawMode: "triple" })).toEqual({ count: 3, method: "standard" });
    expect(resolveDraw({ count: 5, method: "longAgo" })).toEqual({ count: 5, method: "longAgo" });
    expect(resolveDraw({ count: 99, method: "未知" })).toEqual({ count: 5, method: "standard" });
  });

  it("理由は使った方式だけを根拠にし、均等抽選では店ごとの理由を作らない", () => {
    expect(buildDrawReasons(scored("a"), "uniform", NOW)).toEqual([
      "条件に合うお店から、同じ確率で選びました",
    ]);
    expect(
      buildDrawReasons(
        scored("a", { visited: true, lastVisitedAt: daysAgo(100) }),
        "longAgo",
        NOW,
      )[0],
    ).toBe("前回の訪問から100日経っています");
    expect(buildDrawReasons(scored("a", { createdAt: daysAgo(3) }), "newcomer", NOW)[0]).toBe(
      "3日前に保存したお店です",
    );
  });

  it("条件と食い違うときと、優先の対象が無いときは説明する", () => {
    expect(drawMethodConflict("unvisited", { visitedOnly: true })).toContain(
      "未訪問の対象はありません",
    );
    expect(drawMethodConflict("longAgo", { excludeVisited: true })).toBeDefined();
    expect(drawMethodConflict("unvisited", { excludeVisited: true })).toBeUndefined();
    expect(noBoostNote([scored("a", { visited: true })], "unvisited", NOW)).toBeDefined();
    expect(noBoostNote([scored("a")], "unvisited", NOW)).toBeUndefined();
    expect(noBoostNote([scored("a", { visited: true })], "uniform", NOW)).toBeUndefined();
  });
});
