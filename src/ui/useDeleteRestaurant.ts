import { useCallback } from "react";

import type { Restaurant } from "@/domain/models";
import { useTrash } from "@/ui/useTrash";

/**
 * 一覧の行からの店舗削除。画面側で1つだけ作り、各行へは参照の変わらない関数として配る
 * (行ごとに mutation を持たせると、行の React.memo が効かなくなる)。
 */
export function useDeleteRestaurant(): (restaurant: Restaurant) => void {
  const { confirm } = useTrash();
  return useCallback(
    (restaurant: Restaurant) => {
      void confirm({ kind: "restaurants", ids: [restaurant.id], name: restaurant.name });
    },
    [confirm],
  );
}
