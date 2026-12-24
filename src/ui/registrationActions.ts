import type { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";

import { localSqliteRepository } from "@/data/sqlite";
import { DraftConflictError } from "@/domain/draft";
import type { Draft } from "@/domain/models";
import {
  undoRegistration,
  type RegistrationReceipt,
} from "@/services/registration/registration";
import { refreshRestaurantQueries } from "@/state/restaurantQueries";
import { showToast } from "@/ui/Toast";

/** 新規登録の完了表示。直前に作った分だけを取り消せる (docs/specs/save-and-browse.md A4)。 */
export async function showRegisteredToast(
  queryClient: QueryClient,
  receipt: RegistrationReceipt,
  message = "保存しました",
): Promise<void> {
  const hiddenBy = await findHidingSmartList(receipt.restaurant.id).catch(() => null);
  const note = hiddenBy
    ? `。いま表示中の「${hiddenBy}」の条件には合わないため、一覧には出ません`
    : "";
  showToast(message + note, [
    {
      label: "開く",
      onPress: () =>
        router.push({ pathname: "/restaurant/[id]", params: { id: receipt.restaurant.id } }),
    },
    {
      label: "取り消す",
      onPress: () => {
        undoRegistration(localSqliteRepository, receipt)
          .then((undone) =>
            showToast(
              undone
                ? receipt.draft
                  ? "保存を取り消し、下書きに戻しました"
                  : "保存を取り消しました"
                : "保存したあとに変更されているため、取り消しませんでした",
            ),
          )
          .catch(() => showToast("取り消せませんでした"))
          .finally(() => refreshRestaurantQueries(queryClient));
      },
    },
  ]);
}

/** 選んでいるスマートリストの条件に合わず、保存しても一覧に出ない店なら、そのリスト名を返す。 */
export async function findHidingSmartList(restaurantId: string): Promise<string | null> {
  const list = await localSqliteRepository.lists.getActiveList();
  if (!list?.smart) return null;
  const visible = await localSqliteRepository.restaurants.isInActiveList(restaurantId);
  return visible ? null : list.name;
}

/** とりあえず保存の完了表示。created が false(既存の下書きの更新)なら取り消しは出さない。 */
export function showDraftSavedToast(
  queryClient: QueryClient,
  draft: Draft,
  { created }: { created: boolean },
): void {
  showToast("あとで整理に保存しました", [
    { label: "開く", onPress: () => router.push(`/draft-form?id=${draft.id}` as never) },
    ...(created
      ? [
          {
            label: "取り消す",
            onPress: () => {
              // 保存後に別の画面で更新されていれば消さない。
              localSqliteRepository.drafts
                .consume(draft.id, draft.updatedAt)
                .then(() => showToast("保存を取り消しました"))
                .catch((error) =>
                  showToast(
                    error instanceof DraftConflictError
                      ? "保存したあとに変更されているため、取り消しませんでした"
                      : "取り消せませんでした",
                  ),
                )
                .finally(() => refreshRestaurantQueries(queryClient));
            },
          },
        ]
      : []),
  ]);
}
