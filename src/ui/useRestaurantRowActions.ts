import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef } from "react";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { openRestaurantMap } from "@/ui/openLink";
import { showToast } from "@/ui/Toast";
import { useDeleteRestaurant } from "@/ui/useDeleteRestaurant";

export interface RestaurantRowActions {
  onRequestDelete: (restaurant: Restaurant) => void;
  onToggleFavorite: (restaurant: Restaurant) => void;
  onTogglePin: (restaurant: Restaurant) => void;
  onOpenMap: (restaurant: Restaurant) => void;
}

/**
 * 一覧の行と店舗詳細で共用する、お気に入り・ピン留め・地図・削除の操作
 * (docs/specs/save-and-browse.md B6・B7、docs/specs/pinned-restaurants.md)。
 * 参照を固定して返し、行の React.memo を効かせる。
 *
 * undoFavoriteRemoval は、お気に入り限定の一覧のように、外した行がその場で消える画面で渡す。
 */
export function useRestaurantRowActions({
  undoFavoriteRemoval = false,
}: { undoFavoriteRemoval?: boolean } = {}): RestaurantRowActions {
  const queryClient = useQueryClient();
  const onRequestDelete = useDeleteRestaurant();
  // 連打中は最後の書き込みが終わってから取り直し、途中の値で表示が戻るのを防ぐ。
  const pendingRef = useRef(0);

  const apply = useCallback(
    async (restaurant: Restaurant, patch: Partial<Restaurant>, write: () => Promise<void>) => {
      const update = (item: Restaurant) =>
        item.id === restaurant.id ? { ...item, ...patch } : item;
      queryClient.setQueriesData<unknown>({ queryKey: ["restaurants"] }, (data: unknown) => {
        if (Array.isArray(data)) return data.map(update);
        return isRestaurant(data) ? update(data) : data;
      });
      pendingRef.current += 1;
      try {
        await write();
        return true;
      } catch {
        return false;
      } finally {
        pendingRef.current -= 1;
        // 失敗したときも取り直して、保存されている値へ戻す。
        if (pendingRef.current === 0) {
          for (const key of ["restaurants", "viewHistory", "stats"]) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
      }
    },
    [queryClient],
  );

  const setFavorite = useCallback(
    async (restaurant: Restaurant, favorite: boolean) => {
      const saved = await apply(restaurant, { favorite }, () =>
        localSqliteRepository.restaurants.setFavorite(restaurant.id, favorite),
      );
      if (!saved) showToast("お気に入りを変更できませんでした。もう一度お試しください");
      return saved;
    },
    [apply],
  );

  const onToggleFavorite = useCallback(
    (restaurant: Restaurant) => {
      const favorite = !restaurant.favorite;
      void setFavorite(restaurant, favorite).then((saved) => {
        if (saved && !favorite && undoFavoriteRemoval) {
          showToast(`「${restaurant.name}」をお気に入りから外しました`, [
            { label: "取り消す", onPress: () => void setFavorite(restaurant, true) },
          ]);
        }
      });
    },
    [setFavorite, undoFavoriteRemoval],
  );

  const onTogglePin = useCallback(
    (restaurant: Restaurant) => {
      const pinned = !restaurant.pinnedAt;
      void apply(restaurant, { pinnedAt: pinned ? new Date().toISOString() : undefined }, () =>
        localSqliteRepository.restaurants.setPinned(restaurant.id, pinned),
      ).then((saved) => {
        if (!saved) showToast("ピン留めを変更できませんでした。もう一度お試しください");
      });
    },
    [apply],
  );

  return useMemo(
    () => ({
      onRequestDelete,
      onToggleFavorite,
      onTogglePin,
      onOpenMap: openRestaurantMap,
    }),
    [onRequestDelete, onToggleFavorite, onTogglePin],
  );
}

function isRestaurant(data: unknown): data is Restaurant {
  return typeof data === "object" && data !== null && "id" in data && "desireLevel" in data;
}
