import type { WrappedSnapshot } from "./wrapped";

/**
 * 年間振り返りのストーリーズに、どのカードをどの順で出すかを決める純粋関数
 * (docs/specs/annual-review.md #ストーリーズ)。データが条件に届かないカードは出さない。
 */
export type WrappedStoryId =
  | "opening"
  | "empty"
  | "summary"
  | "dormant"
  | "calendar"
  | "streak"
  | "months"
  | "labels"
  | "regular"
  | "decisions"
  | "achievements"
  | "locked"
  | "ending";

/** Pro で見られるカードを、出せるものだけ順に。 */
function proStories(snapshot: WrappedSnapshot): WrappedStoryId[] {
  // 記録が少ない年は、まとめと年間カレンダーだけの短いストーリーにする。
  if (snapshot.dataLevel === "light") return ["calendar"];
  const { review } = snapshot;
  const stories: WrappedStoryId[] = [];
  if (review.dormantVisited.count > 0) stories.push("dormant");
  stories.push("calendar");
  if (snapshot.weeklyStreak) stories.push("streak");
  stories.push("months");
  if (review.topGenres.length > 0 || review.topAreas.length > 0) stories.push("labels");
  if (review.mostVisited) stories.push("regular");
  if (snapshot.decisions.decidedCount > 0) stories.push("decisions");
  if (snapshot.achievements.length > 0) stories.push("achievements");
  return stories;
}

export function buildWrappedStories(snapshot: WrappedSnapshot, isPro: boolean): WrappedStoryId[] {
  if (snapshot.dataLevel === "empty") return ["opening", "empty"];
  if (!isPro) return ["opening", "summary", "locked"];
  return ["opening", "summary", ...proStories(snapshot), "ending"];
}

/** 未購入の人に「続きにあるもの」として見せるカード。実際に出せるものだけを並べる。 */
export function lockedStories(snapshot: WrappedSnapshot): WrappedStoryId[] {
  return proStories(snapshot);
}

/**
 * ストーリーズの描画側(WebView)へ渡す形にする。描画に使わない写真のパスは落とし、
 * 未購入なら無料のまとめに必要な値だけにする(ロック中の中身を WebView へ渡さない)。
 */
export function toStorySnapshot(snapshot: WrappedSnapshot, isPro: boolean): WrappedSnapshot {
  const review = { ...snapshot.review, photos: [] };
  if (isPro) return { ...snapshot, review };
  return {
    ...snapshot,
    review: {
      ...review,
      firstTimeCount: 0,
      dormantVisited: { count: 0, items: [] },
      mostVisited: null,
      busiestMonth: null,
      topGenres: [],
      topAreas: [],
    },
    activeDays: 0,
    dailyVisits: [],
    monthlyVisits: new Array<number>(12).fill(0),
    weeklyStreak: null,
    decisions: { decidedCount: 0, byMode: [], decidingTime: null, wentFromDecisionCount: 0 },
    achievements: [],
  };
}

/** 所要時間を「1時間5分」の形に。1 分未満は秒で出す(切り捨て。水増ししない)。 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}秒`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  return minutes === 0 ? `${hours}時間` : `${hours}時間${minutes}分`;
}
