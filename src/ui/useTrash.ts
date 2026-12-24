import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { Alert } from "react-native";

import { TRASH_RETENTION_DAYS } from "@/config/trash";
import { localSqliteRepository } from "@/data/sqlite";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { useSingleMutation } from "@/state/useSingleMutation";
import { refreshVisitQueries } from "@/state/visitQueries";
import { showToast } from "@/ui/Toast";

/** ゴミ箱への移動・復元のあとの取り直し。店・訪問・集計・記録うながしのすべてに効く。 */
export function refreshAfterTrash(queryClient: QueryClient): void {
  refreshRestaurantQueries(queryClient);
  refreshVisitQueries(queryClient);
  for (const key of ["trash", "pendingRecordPrompt", "decisionHistory"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

type Kind = "restaurants" | "visits";
interface TrashInput {
  kind: Kind;
  ids: string[];
  /** ゴミ箱へ移したあとの画面の片付け(閉じる・選択を解くなど)。 */
  onDone?: () => void;
}

/**
 * 店・訪問記録の削除の確認と実行 (docs/specs/follow-up/data-protection.md SAFE01)。
 * 消える範囲と戻せる期限を先に見せ、直後はトーストから取り消せる。
 */
export function useTrash() {
  const queryClient = useQueryClient();
  const asking = useRef(false);
  const { mutate, isPending } = useSingleMutation<string, TrashInput>({
    mutationFn: ({ kind, ids }) =>
      localSqliteRepository.transaction(() =>
        kind === "restaurants"
          ? localSqliteRepository.trash.trashRestaurants(ids)
          : localSqliteRepository.trash.trashVisits(ids),
      ),
    onSuccess: (deletionId, { kind, ids, onDone }) => {
      refreshAfterTrash(queryClient);
      onDone?.();
      const what = kind === "restaurants" ? "お店" : "記録";
      showToast(`${ids.length > 1 ? `${ids.length}件の` : ""}${what}をゴミ箱に移しました`, [
        {
          label: "取り消す",
          onPress: () => {
            localSqliteRepository
              .transaction(() => localSqliteRepository.trash.restoreDeletion(deletionId))
              .then(() => showToast("元に戻しました"))
              .catch(() => showToast("元に戻せませんでした。設定の「ゴミ箱」から戻せます"))
              .finally(() => refreshAfterTrash(queryClient));
          },
        },
      ]);
    },
    onError: () =>
      Alert.alert("削除に失敗しました", "何も消えていません。もう一度お試しください。"),
  });

  const confirm = useCallback(
    async (input: TrashInput & { name?: string }) => {
      if (input.ids.length === 0 || asking.current) return;
      asking.current = true;
      let visitNote = "";
      try {
        if (input.kind === "restaurants") {
          const count = await localSqliteRepository.trash.countVisits(input.ids);
          visitNote = count > 0 ? `行った記録${count}件も一緒に移します。` : "";
        }
      } catch {
        visitNote = "行った記録も一緒に移します。";
      } finally {
        asking.current = false;
      }
      const what = input.kind === "restaurants" ? "お店" : "記録";
      const target = input.name ? `「${input.name}」` : `選んだ${input.ids.length}件の${what}`;
      Alert.alert(
        `${what}を削除`,
        `${target}をゴミ箱に移しますか？\n${visitNote}${TRASH_RETENTION_DAYS}日間は、設定の「ゴミ箱」から戻せます。`,
        [
          { text: "キャンセル", style: "cancel" },
          { text: "ゴミ箱に移す", style: "destructive", onPress: () => mutate(input) },
        ],
      );
    },
    [mutate],
  );

  return { confirm, isPending };
}
