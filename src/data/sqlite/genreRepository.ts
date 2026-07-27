import { and, eq, sql } from "drizzle-orm";

import type { GenreRepository } from "@/data/repository";
import type { Genre } from "@/domain/models";
import { assertWithinLimit, type ProProvider } from "@/services/entitlement/limits";

import type { db as Database } from "./client";
import { toGenre } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { genres, restaurantGenres } from "./schema";
import { withTransaction } from "./transaction";
import { newId, nowIso } from "./util";

/**
 * ジャンルのプリセット。初回起動でシードする(登録フォームの旧GENRE_PRESETSを置き換え)。
 * iconはIoniconsのアイコン名(タグと同じプリセット)、colorは表示色(src/ui/tagIcons.tsのパレット)。
 */
const SYSTEM_GENRE_PRESETS: { name: string; icon: string; color: string }[] = [
  { name: "焼肉", icon: "flame", color: "#EF4444" },
  { name: "焼鳥", icon: "flame", color: "#F97316" },
  { name: "ラーメン", icon: "restaurant", color: "#F59E0B" },
  { name: "カフェ", icon: "cafe", color: "#8B5CF6" },
  { name: "居酒屋", icon: "beer", color: "#10B981" },
];

/**
 * ジャンルマスタ (docs/database/schema.md `genres`)。
 * restaurants.genreは名前文字列のままで、アイコン/色はこのマスタを名前で引いて解決する。
 */
export class SqliteGenreRepository implements GenreRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    private readonly isPro: ProProvider = async () => false,
  ) {}

  async listGenres(): Promise<Genre[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(genres).where(eq(genres.ownerId, ownerId));
    return rows.map(toGenre);
  }

  async createGenre(name: string, icon?: string, color?: string): Promise<Genre> {
    const ownerId = await this.ownerId();
    // 無料上限は「ユーザー作成分」で数える(プリセット=is_system は除く)。
    const [{ c }] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(genres)
      .where(and(eq(genres.ownerId, ownerId), eq(genres.isSystem, 0)));
    await assertWithinLimit("genres", Number(c), this.isPro);
    const [row] = await this.db
      .insert(genres)
      .values({ id: newId(), ownerId, name, icon, color, createdAt: nowIso() })
      .returning();
    return toGenre(row);
  }

  async listGenresWithCounts(): Promise<(Genre & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(genres).where(eq(genres.ownerId, ownerId));
    const counts = await this.db
      .select({ genreId: restaurantGenres.genreId, c: sql<number>`count(*)` })
      .from(restaurantGenres)
      .groupBy(restaurantGenres.genreId);
    const countMap = new Map(counts.map((row) => [row.genreId, Number(row.c)]));
    return rows.map((row) => ({ ...toGenre(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async updateGenre(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Genre> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof genres.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(genres)
      .set(values)
      .where(and(eq(genres.id, id), eq(genres.ownerId, ownerId)))
      .returning();
    return toGenre(row);
  }

  async deleteGenre(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(genres).where(and(eq(genres.id, id), eq(genres.ownerId, ownerId)));
  }

  async setRestaurantGenres(restaurantId: string, genreIds: string[]): Promise<void> {
    await this.db
      .delete(restaurantGenres)
      .where(eq(restaurantGenres.restaurantId, restaurantId));
    if (genreIds.length === 0) return;
    await this.db
      .insert(restaurantGenres)
      .values(genreIds.map((genreId) => ({ restaurantId, genreId })));
  }

  async seedSystemGenres(): Promise<void> {
    // 初回起動の同期処理。プリセット件数ぶんのコミットをまとめて起動時間を縮める。
    const ownerId = await this.ownerId();
    return withTransaction(this.db, () => this.insertPresets(ownerId));
  }

  private async insertPresets(ownerId: string): Promise<void> {
    const now = nowIso();
    for (const preset of SYSTEM_GENRE_PRESETS) {
      // 同名ジャンルをユーザーが先に作っていたら上書きしない。
      await this.db
        .insert(genres)
        .values({
          id: newId(),
          ownerId,
          name: preset.name,
          icon: preset.icon,
          color: preset.color,
          isSystem: 1,
          createdAt: now,
        })
        .onConflictDoNothing({ target: [genres.ownerId, genres.name] });
    }
  }
}
