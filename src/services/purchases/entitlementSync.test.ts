import {
  confirmProAfterPurchase,
  hasActiveEntitlement,
  pickProPackage,
  syncProEntitlement,
} from "./entitlementSync";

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
  function pkg(
    packageType: string,
    productCategory: string | null,
    productType: string,
  ): { packageType: string; product: { productCategory: string | null; productType: string } } {
    return { packageType, product: { productCategory, productType } };
  }

  it("takes a lifetime non-subscription package", () => {
    const lifetime = pkg("LIFETIME", "NON_SUBSCRIPTION", "NON_CONSUMABLE");
    expect(pickProPackage({ lifetime })).toBe(lifetime);
  });

  it("never falls back to another package when lifetime is missing", () => {
    expect(pickProPackage({ lifetime: null })).toBeNull();
    expect(pickProPackage(null)).toBeNull();
  });

  it("rejects a subscription placed in the lifetime slot", () => {
    expect(
      pickProPackage({ lifetime: pkg("LIFETIME", "SUBSCRIPTION", "AUTO_RENEWABLE_SUBSCRIPTION") }),
    ).toBeNull();
    expect(
      pickProPackage({
        lifetime: pkg("LIFETIME", "NON_SUBSCRIPTION", "NON_RENEWABLE_SUBSCRIPTION"),
      }),
    ).toBeNull();
  });

  it("rejects a package that is not of lifetime type", () => {
    expect(
      pickProPackage({ lifetime: pkg("MONTHLY", "NON_SUBSCRIPTION", "NON_CONSUMABLE") }),
    ).toBeNull();
  });
});

describe("confirmProAfterPurchase", () => {
  it("trusts the purchase result when it already grants pro", async () => {
    const refetch = jest.fn(async () => false);
    await expect(confirmProAfterPurchase(true, refetch)).resolves.toBe(true);
    expect(refetch).not.toHaveBeenCalled();
  });

  it("asks the store again when the purchase result lacks pro", async () => {
    await expect(confirmProAfterPurchase(false, async () => true)).resolves.toBe(true);
    await expect(confirmProAfterPurchase(false, async () => false)).resolves.toBe(false);
  });

  it("treats an unreachable store as not granted", async () => {
    await expect(
      confirmProAfterPurchase(false, async () => {
        throw new Error("offline");
      }),
    ).resolves.toBe(false);
  });
});
