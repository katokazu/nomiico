import type { QueryClient } from "@tanstack/react-query";

import { localSqliteRepository } from "@/data/sqlite";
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
