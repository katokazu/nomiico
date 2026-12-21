import { findExistingOwnerId } from "./ownerId";
import { appUser } from "./schema";
import { createTestDb } from "./testDb";

jest.mock("expo-secure-store", () => ({}));

describe("findExistingOwnerId", () => {
  it("returns undefined on a fresh database", async () => {
    expect(await findExistingOwnerId(createTestDb())).toBeUndefined();
  });

  it("returns the owner restored with the database", async () => {
    const db = createTestDb();
    await db.insert(appUser).values([
      { id: "later", createdAt: "2026-02-01T00:00:00.000Z" },
      { id: "restored", createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(await findExistingOwnerId(db)).toBe("restored");
  });
});
