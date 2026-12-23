import { act } from "react";

import { renderHook } from "@/testing/renderHook";

import { useSingleMutation } from "./useSingleMutation";

jest.mock("@tanstack/react-query", () => {
  const actual = jest.requireActual("@tanstack/react-query");
  const client = new actual.QueryClient({ defaultOptions: { mutations: { gcTime: 0 } } });
  return { ...actual, useMutation: (options: object) => actual.useMutation(options, client) };
});

/** react-query は通知を setTimeout でまとめるため、それが終わるまで待つ。 */
const flush = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 5)));

describe("useSingleMutation", () => {
  afterEach(flush);

  it("同じ描画の中の連打は1回だけ実行し、失敗後は再操作できる", async () => {
    let fail = true;
    const mutationFn = jest.fn(async () => {
      if (fail) throw new Error("x");
    });
    const { result } = await renderHook(() => useSingleMutation<void>({ mutationFn }), undefined);
    await act(async () => {
      result.current.mutate();
      result.current.mutate();
    });
    expect(mutationFn).toHaveBeenCalledTimes(1);
    fail = false;
    await act(async () => result.current.mutate());
    expect(mutationFn).toHaveBeenCalledTimes(2);
    await flush();
  });

  it("lockAfterSuccess では成功後も受け付けず、unlock で次へ進める", async () => {
    const mutationFn = jest.fn(async () => {});
    const { result } = await renderHook(
      () => useSingleMutation<void>({ mutationFn, lockAfterSuccess: true }),
      undefined,
    );
    await act(async () => result.current.mutate());
    await act(async () => result.current.mutate());
    expect(mutationFn).toHaveBeenCalledTimes(1);
    await act(async () => {
      result.current.unlock();
      result.current.mutate();
    });
    expect(mutationFn).toHaveBeenCalledTimes(2);
    await flush();
  });
});
