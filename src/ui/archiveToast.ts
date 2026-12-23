import type { QueryClient } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { showToast } from "@/ui/Toast";

/** アーカイブの完了表示。取り消すと、今回アーカイブした店だけをまとめて戻す。 */
export function showArchivedToast(queryClient: QueryClient, ids: string[]): void {
  showToast(ids.length === 1 ? "アーカイブしました" : `${ids.length}件をアーカイブしました`, [
    {
      label: "取り消す",
      onPress: () => {
        localSqliteRepository
          .transaction(async () => {
            for (const id of ids) {
              await localSqliteRepository.restaurants.setArchived(id, false);
            }
          })
          .then(() => showToast("元に戻しました"))
          .catch(() => showToast("元に戻せませんでした。「アーカイブしたお店」から戻せます"))
          .finally(() => {
            refreshRestaurantQueries(queryClient);
            void queryClient.invalidateQueries({ queryKey: ["visits"] });
            void queryClient.invalidateQueries({ queryKey: ["pendingRecordPrompt"] });
          });
      },
    },
  ]);
}
