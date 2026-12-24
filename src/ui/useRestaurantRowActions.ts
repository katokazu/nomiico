import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef } from "react";
import { create } from "zustand";

import { localSqliteRepository } from "@/data/sqlite";
import type { Restaurant } from "@/domain/models";
import { NORMAL_PIN_ID } from "@/domain/pins";
import { usePinSheetStore, useQuickPin, type QuickPin } from "@/state/pins";
import { openRestaurantMap } from "@/ui/openLink";
import { showToast } from "@/ui/Toast";
import { useDeleteRestaurant } from "@/ui/useDeleteRestaurant";

interface QuickMenuState {
  target: { restaurant: Restaurant; actions: RestaurantRowActions } | null;
  open: (restaurant: Restaurant, actions: RestaurantRowActions) => void;
  close: () => void;
}

export const useQuickMenuStore = create<QuickMenuState>((set) => ({
  target: null,
  open: (restaurant, actions) => set({ target: { restaurant, actions } }),
  close: () => set({ target: null }),
}));

export interface RestaurantRowActions {
  onRequestDelete: (restaurant: Restaurant) => void;
  onToggleFavorite: (restaurant: Restaurant) => void;
  /** 短押しで付け外しする種類。行はこの種類の状態を示す。 */
  quickPin: QuickPin;
  onTogglePin: (restaurant: Restaurant) => void;
  /** すべての種類から選ぶ(ピンの長押し)。 */
  onOpenPins: (restaurant: Restaurant) => void;
  onOpenMap: (restaurant: Restaurant) => void;
  /** 長押し・「…」で開くクイックメニュー (QUICK07)。 */
  onOpenMenu: (restaurant: Restaurant) => void;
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
  const quickPin = useQuickPin();
  // 連打中は最後の書き込みが終わってから取り直し、途中の値で表示が戻るのを防ぐ。
  const pendingRef = useRef(0);

  const apply = useCallback(
    async (restaurant: Restaurant, patch: Partial<Restaurant>, write: () => Promise<void>) => {
      const update = (item: Restaurant) =>
        item.id === restaurant.id ? { ...item, ...patch } : item;
      // 先に走っていた読み込みが、押す前の値で上書きしないようにする (PERF06)。
      void queryClient.cancelQueries({ queryKey: ["restaurants"] });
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
          for (const key of ["restaurants", "viewHistory", "stats", "pinExpiry"]) {
            void queryClient.invalidateQueries({ queryKey: [key] });
          }
        }
      }
    },
    [queryClient],
  );

  const setFavorite = useCallback(
    (restaurant: Restaurant, favorite: boolean) => {
      const run = async (): Promise<boolean> => {
        const saved = await apply(restaurant, { favorite }, () =>
          localSqliteRepository.restaurants.setFavorite(restaurant.id, favorite),
        );
        if (!saved) {
          showToast("お気に入りを変更できませんでした", [
            { label: "再試行", onPress: () => void run() },
          ]);
        }
        return saved;
      };
      return run();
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
      const { id: pinId, type } = quickPin;
      const pinned = !hasPin(restaurant, pinId);
      const pinnedAt = new Date().toISOString();
      const patch: Partial<Restaurant> = type
        ? {
            pins: [
              ...(restaurant.pins ?? []).filter((pin) => pin.type.id !== pinId),
              ...(pinned ? [{ type, pinnedAt, release: { kind: "manual" as const } }] : []),
            ],
          }
        : { pinnedAt: pinned ? pinnedAt : undefined, pinRelease: undefined };
      const run = async () => {
        const saved = await apply(restaurant, patch, () =>
          localSqliteRepository.transaction(() =>
            localSqliteRepository.pins.setPins(restaurant.id, [{ pinId, pinned }]),
          ),
        );
        if (!saved) {
          showToast("ピン留めを変更できませんでした", [
            { label: "再試行", onPress: () => void run() },
          ]);
        }
      };
      void run();
    },
    [apply, quickPin],
  );

  return useMemo(
    () => {
      const actions: RestaurantRowActions = {
        onRequestDelete,
        onToggleFavorite,
        quickPin,
        onTogglePin,
        onOpenPins: openPinSheet,
        onOpenMap: openRestaurantMap,
        onOpenMenu: (restaurant) => useQuickMenuStore.getState().open(restaurant, actions),
      };
      return actions;
    },
    [onRequestDelete, onToggleFavorite, quickPin, onTogglePin],
  );
}

const openPinSheet = (restaurant: Restaurant) => usePinSheetStore.getState().open(restaurant.id);

export function hasPin(restaurant: Restaurant, pinId: string): boolean {
  return pinId === NORMAL_PIN_ID
    ? !!restaurant.pinnedAt
    : !!restaurant.pins?.some((pin) => pin.type.id === pinId);
}

function isRestaurant(data: unknown): data is Restaurant {
  return typeof data === "object" && data !== null && "id" in data && "desireLevel" in data;
}
