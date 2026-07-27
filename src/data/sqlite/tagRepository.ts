import { and, eq, ne, notInArray, sql } from "drizzle-orm";

import type { TagRepository } from "@/data/repository";
import type { Tag, TagCategory } from "@/domain/models";
import { assertWithinLimit, type ProProvider } from "@/services/entitlement/limits";

import type { db as Database } from "./client";
import { toTag } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { restaurantTags, tags } from "./schema";
import { withTransaction } from "./transaction";
import { newId, nowIso } from "./util";

/**
 * プリセットタグ (docs/domain-models/tag.md #Categories)。初回起動でシードする。
 * シーン(situation)は登録フォームの「シーン」欄の選択肢として使う固定セットのみ。
 * 汎用タグ(雰囲気/特徴/料理/季節)のプリセットは廃止し、ユーザーが自分で作る。
 * iconはIoniconsのアイコン名、colorは表示色(src/ui/tagIcons.tsのパレット)。
 */
const SYSTEM_TAG_PRESETS: { category: TagCategory; name: string; icon?: string; color?: string }[] = [
  { category: "situation", name: "商談", icon: "briefcase", color: "#64748B" },
  { category: "situation", name: "デート", icon: "heart", color: "#EC4899" },
  { category: "situation", name: "友人", icon: "people", color: "#3B82F6" },
  { category: "situation", name: "家族", icon: "home", color: "#10B981" },
  { category: "situation", name: "記念日", icon: "gift", color: "#F59E0B" },
  { category: "situation", name: "宴会", icon: "beer", color: "#F97316" },
  { category: "situation", name: "一人で", icon: "cafe", color: "#8B5CF6" },
];

/** docs/database/schema.md `tags` / `restaurant_tags`。 */
export class SqliteTagRepository implements TagRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    private readonly isPro: ProProvider = async () => false,
  ) {}

  async listTags(): Promise<Tag[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(tags).where(eq(tags.ownerId, ownerId));
    return rows.map(toTag);
  }

  async createTag(name: string, category: TagCategory, icon?: string, color?: string): Promise<Tag> {
    const ownerId = await this.ownerId();
    // 無料上限は「ユーザー作成分」で数える(プリセット=is_system は除く)。
    const [{ c }] = await this.db
      .select({ c: sql<number>`count(*)` })
      .from(tags)
      .where(and(eq(tags.ownerId, ownerId), eq(tags.isSystem, 0)));
    await assertWithinLimit("tags", Number(c), this.isPro);
    const [row] = await this.db
      .insert(tags)
      .values({ id: newId(), ownerId, name, category, icon, color, createdAt: nowIso() })
      .returning();
    return toTag(row);
  }

  async listTagsWithCounts(): Promise<(Tag & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(tags).where(eq(tags.ownerId, ownerId));
    const counts = await this.db
      .select({ tagId: restaurantTags.tagId, c: sql<number>`count(*)` })
      .from(restaurantTags)
      .groupBy(restaurantTags.tagId);
    const countMap = new Map(counts.map((row) => [row.tagId, Number(row.c)]));
    return rows.map((row) => ({ ...toTag(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async updateTag(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Tag> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof tags.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(tags)
      .set(values)
      .where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)))
      .returning();
    return toTag(row);
  }

  async deleteTag(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(tags).where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)));
  }

  async setRestaurantTags(restaurantId: string, tagIds: string[]): Promise<void> {
    await this.db.delete(restaurantTags).where(eq(restaurantTags.restaurantId, restaurantId));
    if (tagIds.length === 0) {
      return;
    }
    await this.db.insert(restaurantTags).values(tagIds.map((tagId) => ({ restaurantId, tagId })));
  }

  async seedSystemTags(): Promise<void> {
    // 初回起動の同期処理。プリセット件数ぶんのコミットをまとめて起動時間を縮める。
    const ownerId = await this.ownerId();
    return withTransaction(this.db, () => this.insertPresets(ownerId));
  }

  private async insertPresets(ownerId: string): Promise<void> {
    const now = nowIso();

    // 旧バージョンでシードした汎用プリセット(situation以外のシステムタグ)を掃除する。
    // 店舗に付与済みのタグはユーザーデータとして残す。
    await this.db
      .delete(tags)
      .where(
        and(
          eq(tags.ownerId, ownerId),
          eq(tags.isSystem, 1),
          ne(tags.category, "situation"),
          notInArray(
            tags.id,
            this.db.select({ tagId: restaurantTags.tagId }).from(restaurantTags),
          ),
        ),
      );

    for (const preset of SYSTEM_TAG_PRESETS) {
      // アイコン/色を持つプリセットは既存行にも反映する(絵文字→Ioniconsへの移行を含む)。
      const conflictSet = {
        isSystem: 1,
        ...(preset.icon === undefined ? {} : { icon: preset.icon }),
        ...(preset.color === undefined ? {} : { color: preset.color }),
      };
      await this.db
        .insert(tags)
        .values({
          id: newId(),
          ownerId,
          name: preset.name,
          category: preset.category,
          icon: preset.icon,
          color: preset.color,
          isSystem: 1,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [tags.ownerId, tags.category, tags.name],
          set: conflictSet,
        });
    }
  }
}
