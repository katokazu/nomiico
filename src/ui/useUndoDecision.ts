import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { Alert } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { UndoDecisionResult } from "@/domain/models";
import { refreshDecisionQueries } from "@/state/decisionQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { showToast } from "@/ui/Toast";

interface UndoInput {
  sessionId: string;
  name?: string;
  onUndone: () => void;
}

/**
 * 直前の決定の取り消し (docs/specs/follow-up/decision.md PICK07)。
 * 訪問の記録・写真・評価と、外へ送った共有には触れない。
 */
export function useUndoDecision() {
  const queryClient = useQueryClient();
  const { mutate, isPending } = useSingleMutation<UndoDecisionResult, UndoInput>({
    mutationFn: ({ sessionId }) =>
      localSqliteRepository.transaction(() => localSqliteRepository.decisions.undo(sessionId)),
    onSuccess: (result, { onUndone }) => {
      refreshDecisionQueries(queryClient);
      if (result === "undone") onUndone();
      else if (result === "alreadyUndone") showToast("この決定はもう取り消されています");
      else showToast("取り消せるのは、いちばん新しい決定だけです");
    },
    onError: () => showToast("取り消せませんでした。もう一度お試しください"),
  });

  const confirm = useCallback(
    async (input: UndoInput) => {
      const target = input.name ? `「${input.name}」に決めたこと` : "この決定";
      const visit = await localSqliteRepository.visits
        .findBySession(input.sessionId)
        .catch(() => null);
      Alert.alert(
        "決定を取り消しますか？",
        visit
          ? `${target}だけを取り消します。行った記録・写真・評価はそのまま残ります。`
          : `${target}を取り消します。「行った？」の確認も出なくなります。`,
        [
          { text: "キャンセル", style: "cancel" },
          {
            text: visit ? "記録は残して取り消す" : "取り消す",
            style: "destructive",
            onPress: () => mutate(input),
          },
        ],
      );
    },
    [mutate],
  );
  return { confirm, isPending };
}
