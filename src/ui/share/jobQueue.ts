/**
 * 画像の生成を 1 件ずつ順に行うキュー。生成は重いので同時に走らせない。
 * 待っている間に新しい依頼が来たら、古い依頼は始めずに捨てる(見せるのは最後の依頼だけのため)。
 */
export class SupersededError extends Error {
  constructor() {
    super("superseded by a newer job");
    this.name = "SupersededError";
  }
}

export function createLatestJobQueue() {
  let running: Promise<unknown> = Promise.resolve();
  let latest = 0;

  return function enqueue<T>(job: () => Promise<T>): Promise<T> {
    latest += 1;
    const id = latest;
    const result = running.then(async () => {
      if (id !== latest) throw new SupersededError();
      const value = await job();
      // 作っている間に新しい依頼が来ていたら、この結果はもう使わない。
      if (id !== latest) throw new SupersededError();
      return value;
    });
    // 失敗しても次の依頼は続ける。
    running = result.catch(() => undefined);
    return result;
  };
}
