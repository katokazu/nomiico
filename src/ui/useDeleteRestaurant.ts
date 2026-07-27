import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { Alert } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { refreshVisitQueries } from "@/state/visitQueries";

/**
 * 店舗削除の確認ダイアログ + 実行。
 *
 * 一覧の行コンポーネント内でuseMutationを張ると、表示中の行数ぶんだけ
 * mutation observerが生まれ、行の再レンダーも重くなる。画面側で1つだけ作り、
 * 各行へは安定した関数参照として配ることでReact.memoが効くようにする。
 */
export function useDeleteRestaurant(): (restaurant: Restaurant) => void {
  const queryClient = useQueryClient();

  const { mutate } = useMutation({
    mutationFn: (id: string) => localSqliteRepository.restaurants.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["restaurants"] });
      // 店舗削除は訪問記録もカスケードで消えるため、記録タブのページングを取り直す。
      refreshVisitQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
    },
  });

  return useCallback(
    (restaurant: Restaurant) => {
      Alert.alert(
        "お店を削除",
        `「${restaurant.name}」を削除しますか？\n訪問記録も一緒に削除され、元に戻せません。`,
        [
          { text: "キャンセル", style: "cancel" },
          { text: "削除", style: "destructive", onPress: () => mutate(restaurant.id) },
        ],
      );
    },
    [mutate],
  );
}
