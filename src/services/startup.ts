import { useEffect, useState } from "react";

/**
 * 起動の計測と、最初の表示のあとに回す処理 (docs/specs/follow-up/quality.md PERF01)。
 * 時刻だけを扱い、店の情報は記録しない。
 */
const jsStartedAt = Date.now();

interface StartupTimes {
  /** JSの読み込み開始からDBの準備が済むまで(ミリ秒)。 */
  databaseReady?: number;
  /** 最初の操作ができるまで(ミリ秒)。本人確認を待った時間は除く。 */
  usable?: number;
  /** この起動でDBを新しく作ったか更新したか。通常の起動と分けて比べる。 */
  updatedDatabase?: boolean;
}

const times: StartupTimes = {};
let lockedSince: number | null = null;
let lockedTotal = 0;
let resolveUsable: () => void = () => {};
const usable = new Promise<void>((resolve) => {
  resolveUsable = resolve;
});

export function markLocked(locked: boolean): void {
  if (times.usable !== undefined) return;
  if (locked) lockedSince ??= Date.now();
  else if (lockedSince !== null) {
    lockedTotal += Date.now() - lockedSince;
    lockedSince = null;
  }
}

export function markDatabaseReady(updated: boolean): void {
  times.databaseReady ??= Date.now() - jsStartedAt;
  times.updatedDatabase ??= updated;
}

/** ホームなど、最初の画面が操作できるようになったときに呼ぶ。2回目以降は何もしない。 */
export function markUsable(): void {
  if (times.usable !== undefined) return;
  times.usable = Date.now() - jsStartedAt - lockedTotal;
  console.info(
    `[startup] db=${times.databaseReady}ms usable=${times.usable}ms updated=${!!times.updatedDatabase}`,
  );
  resolveUsable();
}

export function getStartupTimes(): Readonly<StartupTimes> {
  return times;
}

/** ホームを通らない起動(共有・リンク)でも、これだけ待てば後回しの処理を始める。 */
const FALLBACK_MS = 4000;
/** 最初の描画と操作に場所を譲る時間。 */
const SETTLE_MS = 500;

/** 最初の画面が使えるようになるまで false。通知の予約し直しなど、急がない処理の開始に使う。 */
export function useAfterFirstScreen(ready: boolean): boolean {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    if (!ready || after) return;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      settle ??= setTimeout(() => setAfter(true), SETTLE_MS);
    };
    const fallback = setTimeout(start, FALLBACK_MS);
    void usable.then(start);
    return () => {
      clearTimeout(fallback);
      if (settle) clearTimeout(settle);
    };
  }, [ready, after]);
  return after;
}
