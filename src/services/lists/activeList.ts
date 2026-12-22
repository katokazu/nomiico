import type { QueryClient } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";
import type { RestaurantList } from "@/domain/models";
import { rescheduleReminders } from "@/services/notifications/runtime";
import { requestTodayWidgetUpdate } from "@/widgets/requestUpdate";

/**
 * いま選んでいるリストを切り替える (docs/specs/lists.md #切り替え)。
 * 一覧・候補・検索・今日の一店・件数のキャッシュはすべてリストに依存するため、まとめて取り直す。
 * 思い出す通知もリスト内の店から選び直す(旅行中に地元の店を勧めない)。
 */
export async function switchActiveList(
  queryClient: QueryClient,
  listId: string | null,
): Promise<void> {
  await localSqliteRepository.lists.setActiveListId(listId);
  await queryClient.invalidateQueries();
  void rescheduleReminders();
  // ホーム画面ウィジェットの今日の一店もリストで変わる(docs/specs/widget.md #更新タイミング)。
  requestTodayWidgetUpdate();
}

/**
 * 新しく保存した店を、いま選んでいるリストに入れる (docs/specs/lists.md #新規保存時)。
 * 共有シートからの保存のように、フォームを通らない保存で使う。「すべて」なら何もしない。
 * 入れたリストを返す(保存完了画面で「『京都旅行』に入れました」と見せるため)。
 */
export async function addToActiveList(restaurantId: string): Promise<RestaurantList | null> {
  const active = await localSqliteRepository.lists.getActiveList();
  if (!active) return null;
  await localSqliteRepository.lists.addRestaurantsToList(active.id, [restaurantId]);
  return active;
}
