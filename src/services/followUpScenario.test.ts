import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";
import { applyDrawMethod } from "@/domain/drawMethod";
import { currentRound, reroll, startRounds, toggleKeep } from "@/domain/gachaRounds";
import { scoreCandidates } from "@/domain/scoring";
import type { Shortcut } from "@/domain/shortcuts";
import { validateBundle } from "@/services/backup/bundle";
import { buildBundle } from "@/services/backup/fullBackup";
import { restoreFullBackup } from "@/services/backup/restore";
import { planShortcut } from "@/services/shortcuts";

jest.mock("expo-crypto", () => ({ randomUUID: () => jest.requireActual("crypto").randomUUID() }));

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///app/",
  EncodingType: { Base64: "base64", UTF8: "utf8" },
  getFreeDiskStorageAsync: async () => 1e12,
  makeDirectoryAsync: async () => {},
}));

/**
 * 工程をまたぐ通し確認 (docs/specs/follow-up/claude-instructions.md)。
 * ピン・ショートカット・抽選・決定・訪問・スマートリスト・復元が、同じ店について矛盾しないこと。
 */

async function newRepo() {
  const db = createTestDb();
  await seedTestOwner(db);
  return createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
}
type Repo = Awaited<ReturnType<typeof newRepo>>;

async function snapshot(repo: Repo, name: string) {
  const shops = await repo.restaurants.list({ includeVisited: true, ignoreActiveList: true });
  const shop = shops.find((item) => item.name === name)!;
  const [entry] = await repo.decisions.listHistory({ limit: 10 });
  const lists = await repo.lists.listListsWithCounts();
  return {
    pins: shop.pins!.map(({ type }) => type.name),
    visitCount: shop.visitCount,
    visited: shop.visited,
    decided: [entry.status, entry.restaurant?.name, !!entry.visitId],
    smartCount: lists.find((list) => list.name === "赤の未訪問")?.restaurantCount,
    shops: shops.length,
  };
}

it("赤と緑のピン → ショートカットで3店 → 引き直し → 決定・訪問 → 復元", async () => {
  const repo = await newRepo();
  const red = await repo.pins.createType({ name: "赤", color: "red", icon: "pin" });
  const green = await repo.pins.createType({ name: "緑", color: "green", icon: "heart" });
  const add = async (name: string, priceRange?: string, pinned = true) => {
    const shop = await repo.restaurants.create({ name, sourceType: "manual" });
    if (priceRange) await repo.restaurants.update(shop.id, { priceRange });
    if (pinned) {
      await repo.pins.setPins(shop.id, [
        { pinId: red.id, pinned: true, release: { kind: "visit" } },
        { pinId: green.id, pinned: true },
      ]);
    }
    return shop;
  };
  const eligible = [];
  for (let i = 0; i < 5; i += 1) eligible.push(await add(`対象${i}`, "2000-3000"));
  await add("高い", "8000-10000");
  await add("予算不明");
  await add("ピンなし", "2000-3000", false);
  const done = await add("訪問済み", "2000-3000");
  await repo.restaurants.update(done.id, { visited: true });

  const criteria = {
    pinIds: [red.id],
    excludeVisited: true,
    budgetMax: 4000,
    excludeUnknownBudget: true,
  };
  await repo.lists.createList("赤の未訪問", undefined, undefined, criteria);
  const shortcut: Shortcut = {
    id: "s1",
    version: 1,
    name: "赤から3店",
    criteria,
    target: "gacha",
    draw: { count: 3, method: "uniform" },
  };
  await repo.settings.setPreference("shortcuts", [shortcut]);

  const plan = await planShortcut(repo, shortcut);
  if (plan.kind !== "gacha") throw new Error("not gacha");
  expect(plan.autoStart).toBe(true);
  const session = await repo.decisions.startSession("gacha", plan.filter, { draw: shortcut.draw });
  const poolIds = session.candidates.map(({ restaurantId }) => restaurantId);
  expect([...poolIds].sort()).toEqual(eligible.map(({ id }) => id).sort());

  const now = new Date();
  const scored = applyDrawMethod(
    scoreCandidates(await repo.restaurants.findByIds(poolIds), { now }),
    "uniform",
    now,
  );
  const first = startRounds(scored, 3, () => 0.5);
  expect(new Set(currentRound(first).ids).size).toBe(3);
  const [kept, ...others] = currentRound(first).ids;
  const second = reroll(toggleKeep(first, kept), scored, () => 0.5);
  const next = currentRound(second).ids;
  expect(next[0]).toBe(kept);
  // 残りは2店しかないので、キープ以外は必ず入れ替わる。
  expect(next.slice(1).some((id) => others.includes(id))).toBe(false);
  // 共有は読むだけなので、戻っても抽選の結果は変わらない。
  expect(currentRound(second).ids).toEqual(next);

  await repo.decisions.complete(session.id, kept);
  await repo.visits.recordDecidedVisit(session.id);

  const name = eligible.find(({ id }) => id === kept)!.name;
  const before = await snapshot(repo, name);
  expect(before).toEqual({
    pins: ["緑"],
    visitCount: 1,
    visited: true,
    decided: ["completed", name, true],
    smartCount: 4,
    shops: 9,
  });

  const bundle = await buildBundle(
    await repo.restaurants.list({ includeVisited: true, ignoreActiveList: true }),
    await repo.visits.listRecent(),
    [],
    {
      pinTypes: await repo.pins.listTypes(),
      decisions: await repo.setup.exportDecisions(),
      setup: await repo.setup.exportSetup(),
    },
  );
  const checked = validateBundle(JSON.stringify(bundle));
  if (!checked.ok) throw new Error("invalid");
  const restored = await newRepo();
  await restoreFullBackup(checked.bundle, restored);
  expect(await snapshot(restored, name)).toEqual(before);
  const [saved] = (await restored.settings.getPreferences()).shortcuts!;
  const after = await planShortcut(restored, saved);
  if (after.kind !== "gacha") throw new Error("not gacha");
  expect(await restored.restaurants.countCandidates(after.filter)).toBe(4);
});
