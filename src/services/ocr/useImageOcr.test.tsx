import { act } from "react";

import { autoFillFromOcr, clearOcrFilled } from "@/domain/ocrAssist";
import { renderHook } from "@/testing/renderHook";

import { recognizeImage, type OcrLine } from "./recognizeImage";
import { useImageOcr } from "./useImageOcr";

jest.mock("./recognizeImage", () => ({ recognizeImage: jest.fn() }));

const line = (text: string): OcrLine => ({ text, x: 0, y: 0, width: 10, height: 10 });

function controlled() {
  const pending = new Map<string, (lines: OcrLine[]) => void>();
  jest.mocked(recognizeImage).mockImplementation(
    (uri) => new Promise((resolve) => pending.set(uri, resolve)),
  );
  return pending;
}

describe("useImageOcr", () => {
  it("画像A→Bのあと、Bの結果→Aの結果の順に届いてもAを反映しない", async () => {
    const pending = controlled();
    const onResult = jest.fn();
    const { result, rerender } = await renderHook(
      ({ uri }: { uri: string }) => useImageOcr(uri, { auto: true, onResult }),
      { uri: "A" },
    );
    expect(result.current.state.status).toBe("running");
    await rerender({ uri: "B" });
    await act(async () => pending.get("B")!([line("焼肉B")]));
    await act(async () => pending.get("A")!([line("焼肉A")]));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(result.current.state).toMatchObject({ status: "done", candidates: { names: ["焼肉B"] } });
  });

  it("保存の確定・画面離脱のあとに届いた結果を捨てる", async () => {
    const pending = controlled();
    const onResult = jest.fn();
    const { result, unmount } = await renderHook(
      () => useImageOcr("A", { auto: true, onResult }),
      undefined,
    );
    await act(async () => result.current.cancel());
    await act(async () => pending.get("A")!([line("焼肉A")]));
    await unmount();
    expect(onResult).not.toHaveBeenCalled();
  });

  it("文字なし・失敗を区別せず再試行できる", async () => {
    jest.mocked(recognizeImage).mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce([line("焼肉")]);
    const { result } = await renderHook(() => useImageOcr("A"), undefined);
    expect(result.current.state.status).toBe("idle");
    await act(async () => result.current.start());
    expect(result.current.state.status).toBe("failed");
    await act(async () => result.current.start());
    expect(result.current.state.status).toBe("done");
  });
});

describe("仮入力の規則", () => {
  const candidates = { autoName: "とり吉", autoAddress: "東京都新宿区1" };

  it("空の欄だけに入れ、値がある欄と本人が消した欄は変えない", () => {
    expect(autoFillFromOcr({ name: "", address: "" }, new Set(), candidates).values).toEqual({
      name: "とり吉",
      address: "東京都新宿区1",
    });
    expect(autoFillFromOcr({ name: "既存", address: "" }, new Set(["address"]), candidates).values).toEqual({});
  });

  it("画像を替えたら機械が入れたままの値だけを外す", () => {
    const filled = { name: "とり吉", address: "東京都新宿区1" };
    expect(clearOcrFilled({ name: "とり吉 本店", address: "東京都新宿区1" }, filled)).toEqual({ address: "" });
  });
});
