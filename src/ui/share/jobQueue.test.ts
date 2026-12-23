import { createLatestJobQueue, SupersededError } from "./jobQueue";

describe("createLatestJobQueue", () => {
  it("同時に走らせず、待ちの古い依頼は始めない", async () => {
    const enqueue = createLatestJobQueue();
    const started: string[] = [];
    let release = () => {};
    const first = enqueue(async () => {
      started.push("a");
      await new Promise<void>((resolve) => (release = resolve));
      return "a";
    });
    const firstResult = expect(first).rejects.toBeInstanceOf(SupersededError);
    await Promise.resolve();
    const second = enqueue(async () => started.push("b"));
    const secondResult = expect(second).rejects.toBeInstanceOf(SupersededError);
    const third = enqueue(async () => {
      started.push("c");
      return "c";
    });
    expect(started).toEqual(["a"]);
    release();
    await Promise.all([firstResult, secondResult]);
    await expect(third).resolves.toBe("c");
    expect(started).toEqual(["a", "c"]);
  });

  it("失敗しても次の依頼は動く", async () => {
    const enqueue = createLatestJobQueue();
    await expect(enqueue(() => Promise.reject(new Error("x")))).rejects.toThrow("x");
    await expect(enqueue(async () => "ok")).resolves.toBe("ok");
  });
});
