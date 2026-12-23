import { DraftConflictError, EmptyDraftError, draftTitle } from "@/domain/draft";
import { buildRestaurantsCsv, countImageOnlyDrafts } from "@/services/csv/exportCsv";
import { BUNDLE_APP, BUNDLE_TYPE, type BackupBundle } from "@/services/backup/bundle";

import { SqliteDraftRepository } from "./draftRepository";
import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";

const owner = async () => TEST_OWNER_ID;

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  return {
    db,
    drafts: new SqliteDraftRepository(db, owner),
    imports: new SqliteImportRepository(db, owner),
    lists: new SqliteListRepository(db, owner),
    restaurants: new SqliteRestaurantRepository(db, owner),
  };
}

describe("SqliteDraftRepository", () => {
  it("メモ・画像・URLのどれか一つで保存でき、店舗数と抽選の母数は変わらない", async () => {
    const { drafts, restaurants } = await setup();
    await drafts.create({ memo: "  田中さんが言っていた渋谷の焼肉屋 " });
    await drafts.create({ imageUri: "file:///x/a.jpg" });
    await drafts.create({ urls: ["https://tabelog.com/a", "https://instagram.com/p/1"] });
    expect(await drafts.count()).toBe(3);
    const all = await drafts.list();
    expect(all).toHaveLength(3);
    expect(all.map((draft) => draft.sourceType).sort()).toEqual(["manual", "screenshot", "tabelog"]);
    expect(all.find((draft) => draft.memo)?.memo).toBe("田中さんが言っていた渋谷の焼肉屋");
    expect(await restaurants.countCandidates({})).toBe(0);
    expect(await restaurants.list({ includeVisited: true, includeArchived: true })).toEqual([]);
  });

  it("空白だけ・HTTP以外のURLだけ・初期値だけのフォームでは作らない", async () => {
    const { drafts } = await setup();
    await expect(drafts.create({ memo: " \n " })).rejects.toBeInstanceOf(EmptyDraftError);
    await expect(drafts.create({ urls: ["javascript:alert(1)"] })).rejects.toBeInstanceOf(EmptyDraftError);
    await expect(
      drafts.create({ form: { version: 1, desireLevel: 3, personalRating: 0, favorite: false } }),
    ).rejects.toBeInstanceOf(EmptyDraftError);
    expect(await drafts.count()).toBe(0);
  });

  it("古い画面からの上書きと二重確定を止める", async () => {
    const { drafts } = await setup();
    const draft = await drafts.create({ memo: "A" });
    const updated = await drafts.update(draft.id, { memo: "B" }, draft.updatedAt);
    expect(updated.updatedAt > draft.updatedAt).toBe(true);
    await expect(drafts.update(draft.id, { memo: "C" }, draft.updatedAt)).rejects.toMatchObject({ reason: "updated" });
    await expect(drafts.consume(draft.id, draft.updatedAt)).rejects.toMatchObject({ reason: "updated" });
    await drafts.consume(draft.id, updated.updatedAt);
    await expect(drafts.consume(draft.id, updated.updatedAt)).rejects.toBeInstanceOf(DraftConflictError);
    await drafts.restore(updated);
    expect(await drafts.findById(draft.id)).toEqual(updated);
  });

  it("別の所有者の下書きは見えず、保存時のリストが消えたら名前だけ外れる", async () => {
    const { db, drafts, lists } = await setup();
    await seedTestOwner(db, "other");
    const others = new SqliteDraftRepository(db, async () => "other");
    const list = await lists.createList("京都旅行");
    const draft = await drafts.create({ memo: "A", listId: list.id });
    expect(draft.listName).toBe("京都旅行");
    expect(await others.findById(draft.id)).toBeNull();
    await others.delete(draft.id);
    await lists.deleteList(list.id);
    expect(await drafts.findById(draft.id)).toMatchObject({ listId: list.id, listName: undefined });
  });

  it("見出しは店名、メモ、URL、画像の順に選ぶ", () => {
    expect(draftTitle({ urls: ["https://www.tabelog.com/x"] })).toBe("tabelog.com");
    expect(draftTitle({ urls: [], imageUri: "a" })).toBe("画像のメモ");
    expect(draftTitle({ urls: [], memo: "\n 焼肉 \n渋谷" })).toBe("焼肉");
  });
});

describe("下書きのバックアップ往復", () => {
  const memo = '改行と,カンマ\nと"引用符"';

  it("CSV: 空のDBへ戻り、繰り返しはスキップ、違う内容は競合、取り消しは今回分だけ", async () => {
    const source = await setup();
    const list = await source.lists.createList("京都旅行");
    await source.drafts.create({
      memo,
      urls: ["https://a.example/x|y", "https://b.example/"],
      listId: list.id,
      form: { version: 1, name: "とり吉", tags: [{ id: "old", name: "デート" }] },
    });
    await source.drafts.create({ imageUri: "file:///only.jpg" });
    const exported = await source.drafts.list();
    expect(countImageOnlyDrafts(exported)).toBe(1);
    const csv = buildRestaurantsCsv([], exported);

    const target = await setup();
    const kept = await target.drafts.create({ memo: "元からある下書き" });
    const rows = await target.imports.parseCsv(csv);
    const result = await target.imports.importBackup(rows);
    expect(result).toMatchObject({ created: 0, drafts: { created: 1, skipped: 0, conflicts: 0 } });
    const original = exported.find((draft) => draft.memo)!;
    const restored = (await target.drafts.findById(original.id))!;
    expect(restored).toMatchObject({
      memo,
      urls: original.urls,
      listName: "京都旅行",
      createdAt: original.createdAt,
      form: original.form,
    });

    expect((await target.imports.importBackup(rows)).drafts).toEqual({ created: 0, skipped: 1, conflicts: 0 });
    await target.drafts.update(original.id, { memo: "変更" });
    expect((await target.imports.importBackup(rows)).drafts).toEqual({ created: 0, skipped: 0, conflicts: 1 });
    expect((await target.drafts.findById(original.id))?.memo).toBe("変更");

    await target.imports.undoBatch(result.batchId);
    expect((await target.drafts.list()).map((draft) => draft.id)).toEqual([kept.id]);
  });

  it("CSV: 数式に見える値は無害化して書き出し、復元で元に戻す", async () => {
    const source = await setup();
    const memos = ['=HYPERLINK("https://evil.example","x")', "@SUM(A1)", "+81-3-1234", "-1", "'=元から引用符", "'ただの引用符", "＝SUM(A1)", "＠x"];
    for (const value of memos) await source.drafts.create({ memo: value });
    const shop = await source.restaurants.create({ name: "=1+1", sourceType: "manual" });
    await source.restaurants.update(shop.id, { memo: "=cmd" });
    const csv = buildRestaurantsCsv(await source.restaurants.list({}), await source.drafts.list());
    const target = await setup();
    const rows = await target.imports.parseCsv(csv);
    for (const { raw } of rows) {
      for (const cell of Object.values(raw)) expect(cell).not.toMatch(/^[=+\-@\t\r\n＝＋－＠]/);
    }
    await target.imports.importBackup(rows);
    expect((await target.drafts.list()).map((draft) => draft.memo).sort()).toEqual([...memos].sort());
    expect(await target.restaurants.list({})).toMatchObject([{ name: "=1+1", memo: "=cmd" }]);
  });

  it("下書きが無ければCSVの列は増えない", () => {
    expect(buildRestaurantsCsv([]).includes("row_type")).toBe(false);
  });

  it("フルバックアップ: 画像だけの下書きも戻り、写真の欠落を数える", async () => {
    const { drafts, imports } = await setup();
    const bundle: BackupBundle = {
      app: BUNDLE_APP,
      type: BUNDLE_TYPE,
      version: 2,
      exportedAt: "",
      restaurants: [],
      visits: [],
      drafts: [
        { ref: "d1", urls: [], image: "img1", createdAt: "2026-07-01T00:00:00.000Z" },
        { ref: "d2", urls: [], image: "gone", createdAt: "2026-07-02T00:00:00.000Z" },
        { ref: "d3", urls: [], memo: "文字あり", image: "gone", createdAt: "2026-07-03T00:00:00.000Z" },
      ],
      images: {},
    };
    const resolve = (id: string) => (id === "img1" ? "file:///img1.jpg" : undefined);
    const result = await imports.importFullBackup(bundle, resolve);
    expect(result).toMatchObject({ drafts: { created: 2, skipped: 1, conflicts: 0 }, missingImages: 2 });
    expect((await drafts.findById("d1"))?.imageUri).toBe("file:///img1.jpg");
    expect(await drafts.findById("d2")).toBeNull();
  });
});
