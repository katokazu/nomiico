import type { DecisionSession } from "@/domain/models";

/**
 * 決めた店に行けなかったときの残りの候補 (docs/specs/choice-and-visit.md G8)。
 * スワイプは残した店、投票・順位制は票や点が入った順。1票も入っていない店は最後に回す。
 * leaders は同点1位で、2件以上なら従来どおりルーレットか手動で決める。
 */
export interface Alternatives {
  ids: string[];
  leaders: string[];
}

export function listAlternatives(session: DecisionSession): Alternatives {
  const rest = session.candidates.filter(
    // 取り消した決定では、決めた店が悪かったわけではないので候補に残す。
    (candidate) =>
      session.status === "undone" || candidate.restaurantId !== session.decidedRestaurantId,
  );
  if (session.mode === "swipe") {
    const ids = rest
      .filter((candidate) => candidate.swipeResult === "kept")
      .map((candidate) => candidate.restaurantId);
    return { ids, leaders: ids };
  }
  const sorted = [...rest].sort(
    (a, b) => b.tally - a.tally || (b.score ?? 0) - (a.score ?? 0),
  );
  const top = sorted[0]?.tally;
  return {
    ids: sorted.map((candidate) => candidate.restaurantId),
    leaders: sorted
      .filter((candidate) => candidate.tally === top)
      .map((candidate) => candidate.restaurantId),
  };
}
