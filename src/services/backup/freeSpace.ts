import * as FileSystem from "expo-file-system/legacy";

import { FREE_SPACE_MARGIN_BYTES } from "@/config/backup";

export class NotEnoughSpaceError extends Error {
  constructor() {
    super("端末の空き容量が足りません。");
    this.name = "NotEnoughSpaceError";
  }
}

/** 書き込む前に空き容量を確かめる。空き容量を読めない端末では止めない。 */
export async function requireFreeSpace(bytes: number): Promise<void> {
  const free = await FileSystem.getFreeDiskStorageAsync().catch(() => Infinity);
  if (free < bytes + FREE_SPACE_MARGIN_BYTES) throw new NotEnoughSpaceError();
}
