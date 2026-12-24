import * as FileSystem from "expo-file-system/legacy";

import { protectImage, protectedImageNames } from "./imageProtection";
import { deleteUnusedImages, findUnusedImages, selectUnusedImages } from "./unusedImages";

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///app/",
  getInfoAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  deleteAsync: jest.fn(),
}));
jest.mock("expo-crypto", () => ({}));
jest.mock("expo-image-manipulator", () => ({}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;
const image = (n: number, modifiedAt: number | undefined = 0) => ({
  name: uuid(n),
  size: 1000,
  modifiedAt,
});

describe("selectUnusedImages (U7)", () => {
  it("相対・絶対どちらの形で参照されていても残す", () => {
    const refs = [`images/${uuid(1)}`, `file:///old-container/Documents/images/${uuid(2)}`];
    expect(
      selectUnusedImages([image(1), image(2), image(3)], refs, new Set(), NOW),
    ).toEqual([image(3)]);
  });

  it("新しい・日時不明・使用中・知らない名前のファイルは残す", () => {
    const files = [
      image(1, NOW - DAY + 1),
      { name: uuid(2), size: 1 },
      image(3),
      { name: "../nomiico.db", size: 1, modifiedAt: 0 },
      { name: "memo.jpg", size: 1, modifiedAt: 0 },
    ];
    expect(selectUnusedImages(files, [], new Set([uuid(3)]), NOW)).toEqual([]);
  });
});

describe("不要画像の削除 (U7)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("確認中に使われ始めた画像と、途中で触れた画像は消さない", async () => {
    protectImage(`file:///app/images/${uuid(3)}`);
    expect(protectedImageNames().has(uuid(3))).toBe(true);
    const result = await deleteUnusedImages([image(1), image(2), image(3)], async () => [
      `images/${uuid(2)}`,
    ]);
    expect(result).toEqual({ count: 1, size: 1000 });
    expect(jest.mocked(FileSystem.deleteAsync).mock.calls.map(([uri]) => uri).filter((uri) => !uri.includes("thumbnails/"))).toEqual([
      `file:///app/images/${uuid(1)}`,
    ]);
  });

  it("参照を読めなければ1枚も消さない", async () => {
    await expect(
      deleteUnusedImages([image(1)], () => Promise.reject(new Error("db"))),
    ).rejects.toThrow("db");
    expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
  });

  it("画像フォルダがまだなければ0件", async () => {
    jest.mocked(FileSystem.getInfoAsync).mockResolvedValue({ exists: false } as never);
    expect(await findUnusedImages(async () => [])).toEqual([]);
  });
});
