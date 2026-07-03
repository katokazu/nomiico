import { eq } from "drizzle-orm";

import type { TagRepository } from "@/data/repository";
import type { Tag, TagCategory } from "@/domain/models";

import type { db as Database } from "./client";
import { toTag } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { restaurantTags, tags } from "./schema";
import { newId, nowIso } from "./util";

/** プリセットタグ (docs/domain-models/tag.md #Categories)。初回起動でシードする。 */
const SYSTEM_TAG_PRESETS: { category: TagCategory; name: string; icon?: string }[] = [
  { category: "situation", name: "商談", icon: "💼" },
  { category: "situation", name: "デート", icon: "♡" },
  { category: "situation", name: "友人", icon: "👥" },
  { category: "situation", name: "家族", icon: "🏠" },
  { category: "situation", name: "記念日", icon: "🎉" },
  { category: "situation", name: "宴会", icon: "🍻" },
  { category: "situation", name: "一人で", icon: "☕" },
  { category: "atmosphere", name: "静か" },
  { category: "atmosphere", name: "カジュアル" },
  { category: "atmosphere", name: "高級" },
  { category: "atmosphere", name: "にぎやか" },
  { category: "feature", name: "個室" },
  { category: "feature", name: "駅近" },
  { category: "feature", name: "禁煙" },
  { category: "feature", name: "深夜営業" },
  { category: "food", name: "焼鳥" },
  { category: "food", name: "焼肉" },
  { category: "food", name: "寿司" },
  { category: "food", name: "ラーメン" },
  { category: "food", name: "イタリアン" },
  { category: "season", name: "春" },
  { category: "season", name: "夏" },
  { category: "season", name: "秋" },
  { category: "season", name: "冬" },
];

/** docs/database/schema.md `tags` / `restaurant_tags`。 */
export class SqliteTagRepository implements TagRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listTags(): Promise<Tag[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(tags).where(eq(tags.ownerId, ownerId));
    return rows.map(toTag);
  }

  async createTag(name: string, category: TagCategory, icon?: string): Promise<Tag> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .insert(tags)
      .values({ id: newId(), ownerId, name, category, icon, createdAt: nowIso() })
      .returning();
    return toTag(row);
  }

  async setRestaurantTags(restaurantId: string, tagIds: string[]): Promise<void> {
    await this.db.delete(restaurantTags).where(eq(restaurantTags.restaurantId, restaurantId));
    if (tagIds.length === 0) {
      return;
    }
    await this.db.insert(restaurantTags).values(tagIds.map((tagId) => ({ restaurantId, tagId })));
  }

  async seedSystemTags(): Promise<void> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    for (const preset of SYSTEM_TAG_PRESETS) {
      const conflictSet =
        preset.icon === undefined ? { isSystem: 1 } : { icon: preset.icon, isSystem: 1 };
      await this.db
        .insert(tags)
        .values({
          id: newId(),
          ownerId,
          name: preset.name,
          category: preset.category,
          icon: preset.icon,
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
