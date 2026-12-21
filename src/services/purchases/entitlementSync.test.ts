import { hasActiveEntitlement, pickProPackage, syncProEntitlement } from "./entitlementSync";

function deps(cached: boolean, fetchIsPro: () => Promise<boolean>) {
  const writes: boolean[] = [];
  return {
    writes,
    deps: {
      fetchIsPro,
      readCached: async () => cached,
      writeCached: async (value: boolean) => {
        writes.push(value);
      },
    },
  };
}

describe("hasActiveEntitlement", () => {
  it("detects the pro entitlement among active ones", () => {
    expect(hasActiveEntitlement({ pro: {} }, "pro")).toBe(true);
    expect(hasActiveEntitlement({}, "pro")).toBe(false);
    expect(hasActiveEntitlement({ other: {} }, "pro")).toBe(false);
  });
});

describe("syncProEntitlement", () => {
  it("writes the store value and reports a change", async () => {
    const { deps: d, writes } = deps(false, async () => true);
    await expect(syncProEntitlement(d)).resolves.toEqual({
      isPro: true,
      verified: true,
      changed: true,
    });
    expect(writes).toEqual([true]);
  });

  it("revokes a cached pro when the store says it is no longer active", async () => {
    const { deps: d, writes } = deps(true, async () => false);
    await expect(syncProEntitlement(d)).resolves.toMatchObject({ isPro: false, changed: true });
    expect(writes).toEqual([false]);
  });

  it("refreshes the check time even when unchanged", async () => {
    const { deps: d, writes } = deps(true, async () => true);
    await expect(syncProEntitlement(d)).resolves.toMatchObject({ isPro: true, changed: false });
    expect(writes).toEqual([true]);
  });

  it("keeps the last known value when the store is unreachable", async () => {
    const { deps: d, writes } = deps(true, async () => {
      throw new Error("offline");
    });
    await expect(syncProEntitlement(d)).resolves.toEqual({
      isPro: true,
      verified: false,
      changed: false,
    });
    expect(writes).toEqual([]);
  });
});

describe("pickProPackage", () => {
  it("prefers the lifetime package", () => {
    expect(pickProPackage({ lifetime: "life", availablePackages: ["other", "life"] })).toBe("life");
  });

  it("falls back to the first available package", () => {
    expect(pickProPackage({ lifetime: null, availablePackages: ["a", "b"] })).toBe("a");
  });

  it("returns null when there is no offering or package", () => {
    expect(pickProPackage(null)).toBeNull();
    expect(pickProPackage({ lifetime: null, availablePackages: [] })).toBeNull();
  });
});
