import { useEffect, useRef, useState, type RefObject } from "react";
import type { FlatList, ViewToken } from "react-native";

/**
 * 表示形式を切り替えて行の高さが変わっても、見ていた行のあたりに留める
 * (docs/specs/save-and-browse.md B5・B11)。返り値を FlatList にそのまま渡す。
 */
export function useKeepListPosition<T>(
  listRef: RefObject<FlatList<T> | null>,
  viewMode: string | undefined,
) {
  const firstVisible = useRef(0);
  const lastMode = useRef(viewMode);

  useEffect(() => {
    const previous = lastMode.current;
    lastMode.current = viewMode;
    // 設定の読み込みが終わっただけのときは動かさない。
    if (previous === undefined || previous === viewMode || firstVisible.current === 0) return;
    const index = firstVisible.current;
    const frame = requestAnimationFrame(() =>
      listRef.current?.scrollToIndex({ index, animated: false }),
    );
    return () => cancelAnimationFrame(frame);
  }, [listRef, viewMode]);

  // FlatList はこの2つの参照が変わることを許さないため、初回に作った値を使い続ける。
  const [stable] = useState(() => ({
    viewabilityConfig: { itemVisiblePercentThreshold: 50 },
    onViewableItemsChanged: ({ viewableItems }: { viewableItems: ViewToken<T>[] }) => {
      firstVisible.current = viewableItems[0]?.index ?? 0;
    },
    // まだ測っていない行へは、平均の高さで近くまで動かす。
    onScrollToIndexFailed: (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({
        offset: info.index * info.averageItemLength,
        animated: false,
      });
    },
  }));
  return stable;
}
