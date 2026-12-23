import { isNotNull } from "drizzle-orm";

import type { ImageReferenceRepository } from "@/data/repository";

import type { db as Database } from "./client";
import { drafts, restaurants, visits } from "./schema";

/**
 * 画像を参照している値の一覧 (docs/specs/choice-and-visit.md U7)。
 * 端末の画像フォルダは所有者で分かれていないため、ほかの所有者の行も含めて返す。
 * 画像の列を増やしたら、ここにも加えること(漏れると使用中の画像が整理の対象になる)。
 */
export class SqliteImageReferenceRepository implements ImageReferenceRepository {
  constructor(private readonly db: typeof Database) {}

  async listAll(): Promise<string[]> {
    const sources = [
      [restaurants, restaurants.thumbnailUrl],
      [visits, visits.photoUri],
      [drafts, drafts.imagePath],
    ] as const;
    const uris: string[] = [];
    for (const [table, column] of sources) {
      const rows = await this.db.select({ uri: column }).from(table).where(isNotNull(column));
      uris.push(...rows.map((row) => row.uri as string));
    }
    return uris;
  }
}
