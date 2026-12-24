import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { DraftRepository } from "@/data/repository";
import { DraftConflictError, EmptyDraftError, hasDraftContent, parseDraftForm } from "@/domain/draft";
import type { Draft, DraftForm, SaveDraftInput } from "@/domain/models";
import { detectSourceType, tryNormalizeUrl } from "@/domain/urlNormalize";

import type { db as Database } from "./client";
import { resolveImagePath, toStoredImagePath } from "./imagePath";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { drafts, lists } from "./schema";
import { newId, nowIso } from "./util";

type DraftRow = typeof drafts.$inferSelect;

/** docs/database/schema.md `drafts`。全操作で所有者を照合する。 */
export class SqliteDraftRepository implements DraftRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async create(input: SaveDraftInput): Promise<Draft> {
    if (!hasDraftContent(input)) throw new EmptyDraftError();
    const now = nowIso();
    const id = newId();
    await this.db.insert(drafts).values({
      id,
      ownerId: await this.ownerId(),
      memo: blankToNull(input.memo),
      imagePath: toStoredImagePath(input.imageUri) ?? null,
      urls: serializeUrls(input.urls),
      sourceType: input.sourceType ?? inferSourceType(input),
      listId: input.listId ?? null,
      formData: serializeForm(input.form),
      createdAt: now,
      updatedAt: now,
    });
    return (await this.findById(id))!;
  }

  async findById(id: string): Promise<Draft | null> {
    const ownerId = await this.ownerId();
    const [row] = await this.select(and(eq(drafts.id, id), eq(drafts.ownerId, ownerId))!);
    return row ?? null;
  }

  async list(): Promise<Draft[]> {
    return this.select(eq(drafts.ownerId, await this.ownerId()));
  }

  async count(): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(drafts)
      .where(eq(drafts.ownerId, await this.ownerId()));
    return Number(row?.count ?? 0);
  }

  async update(id: string, patch: SaveDraftInput, expectedUpdatedAt?: string): Promise<Draft> {
    const current = await this.findById(id);
    if (!current) throw new DraftConflictError("missing");
    if (expectedUpdatedAt !== undefined && current.updatedAt !== expectedUpdatedAt) {
      throw new DraftConflictError("updated");
    }
    if (!hasDraftContent({ ...current, ...patch })) throw new EmptyDraftError();

    const values: Partial<typeof drafts.$inferInsert> = {
      updatedAt: laterThan(current.updatedAt),
    };
    if ("memo" in patch) values.memo = blankToNull(patch.memo);
    if ("imageUri" in patch) values.imagePath = toStoredImagePath(patch.imageUri) ?? null;
    if ("urls" in patch) values.urls = serializeUrls(patch.urls);
    if ("listId" in patch) values.listId = patch.listId ?? null;
    if ("form" in patch) values.formData = serializeForm(patch.form);
    else if ("imageUri" in patch && patch.imageUri !== current.imageUri && current.form?.coverFocus) {
      // 別の写真に、前の写真の表示位置を当てない。
      values.formData = serializeForm({ ...current.form, coverFocus: undefined });
    }
    if (patch.sourceType) values.sourceType = patch.sourceType;

    // 読んでから書くまでに別の更新が入っても上書きしないよう、条件に更新日時を含める。
    const updated = await this.db
      .update(drafts)
      .set(values)
      .where(
        and(
          eq(drafts.id, id),
          eq(drafts.ownerId, await this.ownerId()),
          eq(drafts.updatedAt, current.updatedAt),
        ),
      )
      .returning({ id: drafts.id });
    if (updated.length === 0) throw new DraftConflictError("updated");
    return (await this.findById(id))!;
  }

  async delete(id: string): Promise<void> {
    await this.db
      .delete(drafts)
      .where(and(eq(drafts.id, id), eq(drafts.ownerId, await this.ownerId())));
  }

  async consume(id: string, expectedUpdatedAt: string): Promise<void> {
    const deleted = await this.db
      .delete(drafts)
      .where(
        and(
          eq(drafts.id, id),
          eq(drafts.ownerId, await this.ownerId()),
          eq(drafts.updatedAt, expectedUpdatedAt),
        ),
      )
      .returning({ id: drafts.id });
    if (deleted.length === 0) {
      throw new DraftConflictError((await this.findById(id)) ? "updated" : "missing");
    }
  }

  async restore(draft: Draft): Promise<void> {
    await this.db
      .insert(drafts)
      .values({
        id: draft.id,
        ownerId: await this.ownerId(),
        memo: blankToNull(draft.memo),
        imagePath: toStoredImagePath(draft.imageUri) ?? null,
        urls: serializeUrls(draft.urls),
        sourceType: draft.sourceType,
        listId: draft.listId ?? null,
        formData: serializeForm(draft.form),
        createdAt: draft.createdAt,
        updatedAt: draft.updatedAt,
      })
      .onConflictDoNothing();
  }

  async findByNormalizedUrl(normalizedUrl: string): Promise<Draft | null> {
    const all = await this.list();
    return (
      all.find((draft) => draft.urls.some((url) => tryNormalizeUrl(url) === normalizedUrl)) ?? null
    );
  }

  private async select(condition: ReturnType<typeof eq>): Promise<Draft[]> {
    const rows = await this.db
      .select({ draft: drafts, listName: lists.name })
      .from(drafts)
      .leftJoin(lists, and(eq(lists.id, drafts.listId), eq(lists.ownerId, drafts.ownerId)))
      .where(condition)
      .orderBy(desc(drafts.createdAt), asc(drafts.id));
    return rows.map((row) => toDraft(row.draft, row.listName ?? undefined));
  }
}

function toDraft(row: DraftRow, listName: string | undefined): Draft {
  return {
    id: row.id,
    memo: row.memo ?? undefined,
    imageUri: resolveImagePath(row.imagePath ?? undefined),
    urls: row.urls ? (JSON.parse(row.urls) as string[]) : [],
    sourceType: row.sourceType as Draft["sourceType"],
    listId: row.listId ?? undefined,
    listName,
    form: parseForm(row.formData),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 端末内の画像は、店舗写真と同じく相対パスで持つ。 */
export function serializeForm(form: DraftForm | undefined): string | null {
  if (!form) return null;
  return JSON.stringify({
    ...form,
    photos: form.photos?.map((photo) => ({ ...photo, uri: toStoredImagePath(photo.uri) })),
  });
}

function parseForm(data: string | null): DraftForm | undefined {
  const form = data ? parseDraftForm(JSON.parse(data)) : undefined;
  if (!form?.photos) return form;
  return {
    ...form,
    photos: form.photos.map((photo) => ({ ...photo, uri: resolveImagePath(photo.uri)! })),
  };
}

function inferSourceType(input: SaveDraftInput): Draft["sourceType"] {
  if (input.urls && input.urls.length > 0) return detectSourceType(input.urls[0]);
  return input.imageUri ? "screenshot" : "manual";
}

function serializeUrls(urls: string[] | undefined): string | null {
  return urls && urls.length > 0 ? JSON.stringify(urls) : null;
}

function blankToNull(value: string | undefined): string | null {
  return value && value.trim().length > 0 ? value.trim() : null;
}

/** 同じミリ秒の連続更新でも更新日時が必ず進むようにし、二重確定の検出を確実にする。 */
function laterThan(previous: string): string {
  const now = nowIso();
  return now > previous ? now : new Date(new Date(previous).getTime() + 1).toISOString();
}
