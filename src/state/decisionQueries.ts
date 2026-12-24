import type { QueryClient } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";

/** 決定・決め直し・取り消しのあとの取り直し。提案日時が変わるので店舗の一覧も引き直す。 */
export function refreshDecisionQueries(queryClient: QueryClient): void {
  for (const key of ["restaurants", "pendingRecordPrompt", "decisionHistory"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

/** 決定を1回として記録する。戻り値は記録したセッション(取り消し後の決め直しでは新しい ID)。 */
export function completeDecision(sessionId: string, restaurantId: string): Promise<string> {
  return localSqliteRepository.transaction(() =>
    localSqliteRepository.decisions.complete(sessionId, restaurantId),
  );
}
