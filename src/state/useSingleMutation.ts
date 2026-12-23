import { useMutation, type UseMutationOptions } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

/**
 * 実行中の同じ操作を受け付けない useMutation (docs/specs/choice-and-visit.md U3)。
 *
 * isPending は次の描画まで変わらないため、disabled だけでは素早い二度押しを防げない。
 * 押された瞬間に鍵をかけ、失敗したら外して再操作できるようにする。
 * lockAfterSuccess は、成功後に画面を閉じるまでの間の再押下も防ぐ(保存・登録用)。
 */
export function useSingleMutation<TData, TVariables = void>(
  options: UseMutationOptions<TData, Error, TVariables> & { lockAfterSuccess?: boolean },
) {
  const { lockAfterSuccess = false, ...rest } = options;
  const mutation = useMutation<TData, Error, TVariables>(rest);
  const locked = useRef(false);
  const { mutateAsync } = mutation;

  const mutate = useCallback(
    (variables: TVariables) => {
      if (locked.current) return;
      locked.current = true;
      mutateAsync(variables).then(
        () => {
          if (!lockAfterSuccess) locked.current = false;
        },
        () => {
          locked.current = false; // 失敗の案内は onError が行う
        },
      );
    },
    [mutateAsync, lockAfterSuccess],
  );
  /** lockAfterSuccess のまま同じ画面で次の入力を始めるときに外す。 */
  const unlock = useCallback(() => {
    locked.current = false;
  }, []);
  return { ...mutation, mutate, unlock };
}
