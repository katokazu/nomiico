import {
  ANNUAL_PHOTO_LIMIT,
  ANNUAL_TOP_LABELS_LIMIT,
  DORMANT_DAYS,
  DORMANT_VISITED_LIMIT,
  WRAPPED_ACHIEVEMENT_TIERS,
  WRAPPED_DECIDING_MAX_MS,
  WRAPPED_LIGHT_MIN_VISITS,
  WRAPPED_STREAK_MIN_WEEKS,
} from "@/config/annualReview";
import { localSqliteRepository } from "@/data/sqlite";
import { buildWrappedSnapshot, deviceTimeZone, type WrappedSnapshot } from "@/domain/wrapped";

/** その年の集計結果。ストーリーズとシェア画像が同じ値を使う。 */
export async function loadWrappedSnapshot(year: number): Promise<WrappedSnapshot> {
  const [review, decisionSessions] = await Promise.all([
    localSqliteRepository.stats.getAnnualReviewSource(year, ANNUAL_TOP_LABELS_LIMIT),
    localSqliteRepository.stats.listAnnualDecisionSessions(year),
  ]);
  return buildWrappedSnapshot(
    { review, decisionSessions },
    {
      now: new Date(),
      timeZone: deviceTimeZone(),
      dormantDays: DORMANT_DAYS,
      dormantLimit: DORMANT_VISITED_LIMIT,
      photoLimit: ANNUAL_PHOTO_LIMIT,
      lightMinVisits: WRAPPED_LIGHT_MIN_VISITS,
      decidingMaxMs: WRAPPED_DECIDING_MAX_MS,
      streakMinWeeks: WRAPPED_STREAK_MIN_WEEKS,
      achievementTiers: WRAPPED_ACHIEVEMENT_TIERS,
    },
  );
}
