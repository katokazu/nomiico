import { createLocalSqliteRepository } from "@/data/sqlite/localRepository";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "@/data/sqlite/testDb";

import { recoverInterruptedForm } from "./interruptedForm";

jest.mock("@/data/sqlite", () => ({}));

async function setup() {
  const db = createTestDb();
  await seedTestOwner(db);
  return createLocalSqliteRepository(db, async () => TEST_OWNER_ID);
}

describe("登録中に終了したときの回収 (PERF09)", () => {
  it("控えも写真も無ければ何も作らない", async () => {
    const repo = await setup();
    expect(await recoverInterruptedForm(repo, null)).toBeNull();
    expect(await repo.drafts.count()).toBe(0);
  });

  it("入力と撮り終えた写真を下書きに残し、二度は作らない", async () => {
    const repo = await setup();
    await repo.settings.setPreference("unsavedForm", {
      input: {
        memo: "メモ",
        imageUri: "file:///data/images/a.jpg",
        form: { version: 1, name: "途中の店" },
      },
    });
    const draft = await recoverInterruptedForm(repo, "file:///data/images/b.jpg");
    expect(draft).toMatchObject({ memo: "メモ", form: { name: "途中の店" } });
    expect(draft?.imageUri).toContain("a.jpg");
    expect(draft?.form?.photos?.map(({ uri }) => uri)).toEqual([expect.stringContaining("b.jpg")]);
    expect(await recoverInterruptedForm(repo, null)).toBeNull();
    expect(await repo.drafts.count()).toBe(1);
  });

  it("下書きを編集していたときは同じ下書きに戻し、消えていれば新しく作る", async () => {
    const repo = await setup();
    const original = await repo.drafts.create({ memo: "元" });
    const unsaved = { draftId: original.id, input: { memo: "書きかけ" } };
    await repo.settings.setPreference("unsavedForm", unsaved);
    expect(await recoverInterruptedForm(repo, null)).toMatchObject({
      id: original.id,
      memo: "書きかけ",
    });

    await repo.drafts.consume(original.id, (await repo.drafts.findById(original.id))!.updatedAt);
    await repo.settings.setPreference("unsavedForm", unsaved);
    const created = await recoverInterruptedForm(repo, null);
    expect(created?.id).not.toBe(original.id);
    expect(created?.memo).toBe("書きかけ");
  });

  it("保存に失敗したら控えを残し、次の起動でもう一度試せる", async () => {
    const repo = await setup();
    await repo.settings.setPreference("unsavedForm", { input: { memo: "残す" } });
    const create = jest.spyOn(repo.drafts, "create").mockRejectedValueOnce(new Error("disk full"));
    await expect(recoverInterruptedForm(repo, null)).rejects.toThrow("disk full");
    create.mockRestore();
    expect(await recoverInterruptedForm(repo, null)).toMatchObject({ memo: "残す" });
  });
});
