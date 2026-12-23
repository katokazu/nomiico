import { useCallback, useEffect, useRef, useState } from "react";

import { parseRestaurantOcr, type OcrCandidates } from "@/domain/parseRestaurantOcr";

import { recognizeImage } from "./recognizeImage";

export type OcrState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; candidates: OcrCandidates }
  | { status: "failed" };

/**
 * 画像の文字認識を1枚ずつ扱うフック (docs/specs/screenshot-ocr.md O1・O4)。
 * 画像の差し替え・削除・画面離脱のあとに届いた古い結果は捨てる。
 */
export function useImageOcr(
  imageUri: string | undefined,
  { auto = false, onResult }: { auto?: boolean; onResult?: (candidates: OcrCandidates) => void } = {},
) {
  // どの画像に対する状態かを一緒に持ち、画像が替わった瞬間に idle とみなす。
  const [entry, setEntry] = useState<{ uri: string; state: OcrState } | null>(null);
  const requestRef = useRef(0);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  });

  const run = useCallback(async () => {
    if (!imageUri) return;
    const request = ++requestRef.current;
    const isCurrent = () => requestRef.current === request;
    try {
      const candidates = parseRestaurantOcr(await recognizeImage(imageUri));
      if (!isCurrent()) return;
      if (candidates.lines.length === 0) {
        setEntry({ uri: imageUri, state: { status: "failed" } });
        return;
      }
      setEntry({ uri: imageUri, state: { status: "done", candidates } });
      onResultRef.current?.(candidates);
    } catch {
      if (isCurrent()) setEntry({ uri: imageUri, state: { status: "failed" } });
    }
  }, [imageUri]);

  const start = useCallback(async () => {
    if (!imageUri) return;
    setEntry({ uri: imageUri, state: { status: "running" } });
    await run();
  }, [imageUri, run]);

  useEffect(() => {
    let active = true;
    if (auto) void Promise.resolve().then(() => (active ? run() : undefined));
    // 画像が替わるか画面を離れたら、進行中の結果を無効にする。
    return () => {
      active = false;
      requestRef.current += 1;
    };
  }, [auto, run]);

  /** 保存を確定したあとに届く結果を捨てる。 */
  const cancel = useCallback(() => {
    requestRef.current += 1;
  }, []);

  // 自動読み取りでは、結果がまだ無い画像を読み取り中とみなす。
  const state: OcrState =
    entry && entry.uri === imageUri
      ? entry.state
      : { status: auto && imageUri ? "running" : "idle" };
  return { state, start, cancel };
}
