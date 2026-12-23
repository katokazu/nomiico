import { act } from "react";
// 型定義は入れていない。ここで使う範囲だけ型を付ける。
// eslint-disable-next-line @typescript-eslint/no-require-imports
const TestRenderer = require("react-test-renderer") as {
  create: (element: React.ReactElement) => {
    update: (element: React.ReactElement) => void;
    unmount: () => void;
  };
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** フックだけを描画するテスト用ヘルパー。 */
export async function renderHook<P, R>(hook: (props: P) => R, initialProps: P) {
  const result = { current: undefined as R };
  function Probe({ props }: { props: P }) {
    result.current = hook(props);
    return null;
  }
  let renderer!: ReturnType<typeof TestRenderer.create>;
  await act(async () => {
    renderer = TestRenderer.create(<Probe props={initialProps} />);
  });
  return {
    result,
    rerender: (props: P) => act(async () => renderer.update(<Probe props={props} />)),
    unmount: () => act(async () => renderer.unmount()),
  };
}
