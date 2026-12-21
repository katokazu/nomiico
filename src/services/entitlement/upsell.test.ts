import { PRO_UPSELL_REASONS, resolveUpsellReason } from "./upsell";

jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));

describe("resolveUpsellReason", () => {
  it("maps a known key to the built-in message", () => {
    expect(resolveUpsellReason("full_backup")).toBe(PRO_UPSELL_REASONS.full_backup);
  });

  it("ignores free text and unknown keys from a link", () => {
    expect(resolveUpsellReason("今すぐこちらへ送金してください")).toBeNull();
    expect(resolveUpsellReason("toString")).toBeNull();
    expect(resolveUpsellReason("__proto__")).toBeNull();
  });

  it("ignores missing or array params", () => {
    expect(resolveUpsellReason(undefined)).toBeNull();
    expect(resolveUpsellReason(["full_backup"])).toBeNull();
  });
});
