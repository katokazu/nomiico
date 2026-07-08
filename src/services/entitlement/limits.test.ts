import { assertWithinLimit, FREE_LIMITS, LimitReachedError } from "./limits";

describe("assertWithinLimit", () => {
  const proTrue = async () => true;
  const proFalse = async () => false;

  it("allows creation below the free limit for non-pro", async () => {
    await expect(assertWithinLimit("genres", FREE_LIMITS.genres - 1, proFalse)).resolves.toBeUndefined();
  });

  it("blocks creation at the free limit for non-pro", async () => {
    await expect(assertWithinLimit("genres", FREE_LIMITS.genres, proFalse)).rejects.toBeInstanceOf(
      LimitReachedError,
    );
  });

  it("never blocks pro users", async () => {
    await expect(
      assertWithinLimit("genres", FREE_LIMITS.genres + 100, proTrue),
    ).resolves.toBeUndefined();
  });

  it("carries the resource and limit on the error", async () => {
    const error = await assertWithinLimit("hallOfFame", FREE_LIMITS.hallOfFame, proFalse).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(LimitReachedError);
    expect(error.resource).toBe("hallOfFame");
    expect(error.limit).toBe(FREE_LIMITS.hallOfFame);
  });
});
