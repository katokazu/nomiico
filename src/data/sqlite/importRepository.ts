import { and, eq, inArray } from "drizzle-orm";

import type { ImportRepository } from "@/data/repository";
import { draftFingerprint, hasDraftContent, parseDraftForm } from "@/domain/draft";
import type { DraftForm, DraftLabel, ImportResult, ParsedRow, SourceType } from "@/domain/models";
import { buildSearchText, normalizeSearchText, strictNameKey } from "@/domain/searchText";
import { detectSourceType, hostOf, tryNormalizeUrl } from "@/domain/urlNormalize";
import type { BackupBundle } from "@/services/backup/bundle";
import { parseCsvWithHeader } from "@/services/csv/csv";
import {
  isDraftRow,
  parseBackupDraftRow,
  parseBackupRow,
  parseBusinessStatus,
  type BackupDraftRecord,
  type BackupRecord,
  type ImportColumnMapping,
} from "@/services/csv/importFormat";

import type { db as Database } from "./client";
import type { ActiveListProvider } from "./listRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import {
  areas,
  drafts,
  genres,
  importBatches,
  lists,
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantTags,
  restaurants,
  tags,
  visits,
} from "./schema";
import { withTransaction } from "./transaction";
import { newId, nowIso } from "./util";
import { toStoredImagePath } from "./imagePath";

const CHUNK_SIZE = 100;

const SOURCE_TYPES: readonly string[] = [
  "instagram",
  "googlemap",
  "tabelog",
  "line",
  "web",
  "screenshot",
  "manual",
] satisfies SourceType[];

/** 復元で名前から結び直すラベル(ジャンル/エリア/タグ)とリスト。 */
interface LabelNames {
  genres: string[];
  areas: string[];
  tags: string[];
  lists: string[];
}

type LabelMaps = Record<keyof LabelNames, Map<string, string>>;

/**
 * CSV 一括取り込み (docs/specs/csv-import.md)。
 * 「散らばった行きたいを集約する」核心機能。入口は2種類:
 * - importBatch: Google Takeout 形式(店名/URL/メモのみ)。
 * - importBackup: 本アプリの書き出しCSV(全項目)からの復元。
 * 外部サイトのメタデータ補完は行わない。
 */
export class SqliteImportRepository implements ImportRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    /** Takeout 取り込みの新しい店を入れる、いま選んでいるリスト(docs/specs/lists.md)。 */
    private readonly activeListId: ActiveListProvider = async () => null,
  ) {}

  async parseCsv(fileContent: string): Promise<ParsedRow[]> {
    const { rows } = parseCsvWithHeader(fileContent);
    return rows.map((raw) => ({ raw }));
  }

  /**
   * 取り込みは数百〜数千件のINSERTになる。1文ごとの暗黙コミットを避けるため
   * バッチ作成から件数確定までを1トランザクションで囲む。
   * 途中で落ちた場合も中途半端なバッチが残らない。
   */
  async importBatch(
    rows: ParsedRow[],
    mapping: Record<string, string>,
  ): Promise<ImportResult> {
    return withTransaction(this.db, () => this.runImportBatch(rows, mapping));
  }

  private async runImportBatch(
    rows: ParsedRow[],
    mapping: Record<string, string>,
  ): Promise<ImportResult> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const map = mapping as ImportColumnMapping;

    const { existingUrls, existingNames } = await this.loadDedupSets(ownerId);
    const batchId = await this.createBatch(ownerId, "csv", now);

    const seenUrls = new Set<string>();
    const seenNames = new Set<string>();
    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    let skipped = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        const title = map.name ? (row.raw[map.name] ?? "").trim() : "";
        const url = map.url ? (row.raw[map.url] ?? "").trim() : "";
        const note = map.note ? (row.raw[map.note] ?? "").trim() : "";

        // Title / URL の両方が空の行はスキップ(取り込み対象なし)。
        if (!title && !url) {
          skipped += 1;
          continue;
        }

        const normalizedUrl = tryNormalizeUrl(url);
        const name = title || hostOf(url) || "名称未設定";

        if (
          this.isDuplicate(normalizedUrl, name, existingUrls, existingNames, seenUrls, seenNames)
        ) {
          skipped += 1;
          continue;
        }

        toInsert.push({
          id: newId(),
          ownerId,
          name,
          searchName: normalizeSearchText(name),
          sourceUrl: url || undefined,
          sourceType: detectSourceType(url || undefined),
          normalizedUrl,
          rawMetadata: note ? JSON.stringify({ note }) : undefined,
          importBatchId: batchId,
          createdAt: now,
          updatedAt: now,
        });
      } catch {
        // 壊れた行は行単位でスキップし、全体は失敗させない。
        failed += 1;
      }
    }

    await this.insertChunked(toInsert);
    // 散らばった「行きたい」を、いま選んでいるリストへまとめて入れる。
    const addedToList = await this.addToActiveList(toInsert.map((row) => row.id), now);
    const result = await this.finishBatch(batchId, toInsert.length, skipped, failed);
    return addedToList ? { ...result, addedToList } : result;
  }

  private async addToActiveList(restaurantIds: string[], now: string): Promise<string | undefined> {
    const listId = await this.activeListId();
    if (!listId || restaurantIds.length === 0) return undefined;
    const [list] = await this.db.select({ name: lists.name }).from(lists).where(eq(lists.id, listId));
    if (!list) return undefined;
    for (let i = 0; i < restaurantIds.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantLists).values(
        restaurantIds.slice(i, i + CHUNK_SIZE).map((restaurantId) => ({
          restaurantId,
          listId,
          addedAt: now,
        })),
      );
    }
    return list.name;
  }

  async importBackup(rows: ParsedRow[]): Promise<ImportResult> {
    return withTransaction(this.db, () => this.runImportBackup(rows));
  }

  private async runImportBackup(rows: ParsedRow[]): Promise<ImportResult> {
    const ownerId = await this.ownerId();
    const now = nowIso();

    const { existingUrls, existingNames } = await this.loadDedupSets(ownerId);
    const labels = await this.loadLabelMaps(ownerId);
    const batchId = await this.createBatch(ownerId, "backup", now);

    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    // 復元は店舗行の挿入後にラベルを結び直す。店舗IDと名前解決を対で保持する。
    const links: { restaurantId: string; record: BackupRecord }[] = [];
    const draftRecords: BackupDraftRecord[] = [];
    let skipped = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        // 下書きの行は店名が空でも復元する(docs/specs/drafts.md D4)。
        if (isDraftRow(row.raw)) {
          const draft = parseBackupDraftRow(row.raw);
          if (draft) draftRecords.push(draft);
          else failed += 1;
          continue;
        }
        const record = parseBackupRow(row.raw);
        if (!record) {
          skipped += 1;
          continue;
        }
        const normalizedUrl = tryNormalizeUrl(record.sourceUrl);

        if (this.isAlreadySaved(normalizedUrl, record.name, existingUrls, existingNames)) {
          skipped += 1;
          continue;
        }

        const id = newId();
        toInsert.push({
          id,
          ownerId,
          name: record.name,
          searchName: normalizeSearchText(record.name),
          searchText: buildSearchText(record),
          sourceUrl: record.sourceUrl,
          sourceType: detectSourceType(record.sourceUrl),
          normalizedUrl,
          extraUrls: record.extraUrls.length > 0 ? JSON.stringify(record.extraUrls) : undefined,
          address: record.address,
          nearestStation: record.nearestStation,
          priceRange: record.priceRange,
          memo: record.memo,
          phone: record.phone,
          businessStatus: record.businessStatus,
          pinnedAt: record.pinnedAt,
          desireLevel: record.desireLevel,
          favorite: record.favorite ? 1 : 0,
          personalRating: record.personalRating,
          hallOfFame: record.hallOfFame ? 1 : 0,
          visited: record.visited ? 1 : 0,
          visitCount: record.visitCount,
          archived: record.archived ? 1 : 0,
          importBatchId: batchId,
          createdAt: record.createdAt ?? now,
          updatedAt: now,
          lastVisitedAt: record.lastVisitedAt,
        });
        links.push({ restaurantId: id, record });
      } catch {
        failed += 1;
      }
    }

    await this.insertChunked(toInsert);
    await this.restoreLabels(ownerId, now, labels, links);
    const draftCounts = await this.restoreDrafts(ownerId, batchId, now, labels, draftRecords);
    return this.finishBatch(batchId, toInsert.length, skipped, failed, draftCounts);
  }

  async importFullBackup(
    bundle: BackupBundle,
    resolveImage: (imageId: string) => string | undefined,
  ): Promise<ImportResult> {
    return withTransaction(this.db, () => this.runImportFullBackup(bundle, resolveImage));
  }

  private async runImportFullBackup(
    bundle: BackupBundle,
    resolveImage: (imageId: string) => string | undefined,
  ): Promise<ImportResult> {
    const ownerId = await this.ownerId();
    const now = nowIso();

    const { existingUrls, existingNames } = await this.loadDedupSets(ownerId);
    const labels = await this.loadLabelMaps(ownerId);
    const batchId = await this.createBatch(ownerId, "full-backup", now);

    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    const links: { restaurantId: string; record: LabelNames }[] = [];
    const refToId = new Map<string, string>();
    let skipped = 0;
    let failed = 0;
    let missingImages = bundle.missingImages ?? 0;
    const resolveOrCount = (imageId: string | undefined): string | undefined => {
      if (!imageId) return undefined;
      const uri = resolveImage(imageId);
      if (!uri) missingImages += 1;
      return toStoredImagePath(uri);
    };

    for (const r of bundle.restaurants) {
      try {
        const name = (r.name ?? "").trim();
        if (!name) {
          skipped += 1;
          continue;
        }
        const normalizedUrl = tryNormalizeUrl(r.sourceUrl);
        if (this.isAlreadySaved(normalizedUrl, name, existingUrls, existingNames)) {
          skipped += 1;
          continue;
        }
        const id = newId();
        // 登録画像はフルバックアップに同梱したローカル画像を展開先へ復元する。
        const thumbnailUrl = resolveOrCount(r.thumbnailImage);
        toInsert.push({
          id,
          ownerId,
          name,
          searchName: normalizeSearchText(name),
          searchText: buildSearchText(r),
          sourceUrl: r.sourceUrl,
          sourceType: detectSourceType(r.sourceUrl),
          normalizedUrl,
          extraUrls:
            r.extraUrls && r.extraUrls.length > 0 ? JSON.stringify(r.extraUrls) : undefined,
          thumbnailUrl,
          address: r.address,
          nearestStation: r.nearestStation,
          priceRange: r.priceRange,
          memo: r.memo,
          phone: r.phone,
          businessStatus: parseBusinessStatus(r.businessStatus),
          pinnedAt: r.pinnedAt,
          desireLevel: clampInt(r.desireLevel, 3, 1, 5),
          favorite: r.favorite ? 1 : 0,
          personalRating: clampInt(r.personalRating, 0, 0, 5),
          hallOfFame: r.hallOfFame ? 1 : 0,
          visited: r.visited ? 1 : 0,
          visitCount: Math.max(0, Math.trunc(r.visitCount ?? 0)),
          archived: r.archived ? 1 : 0,
          importBatchId: batchId,
          createdAt: r.createdAt ?? now,
          updatedAt: now,
          lastVisitedAt: r.lastVisitedAt,
        });
        links.push({
          restaurantId: id,
          record: {
            genres: r.genres ?? [],
            areas: r.areas ?? [],
            tags: r.tags ?? [],
            lists: r.lists ?? [],
          },
        });
        refToId.set(r.ref, id);
      } catch {
        failed += 1;
      }
    }

    await this.insertChunked(toInsert);
    await this.restoreLabels(ownerId, now, labels, links);

    // 訪問記録は新規作成した店舗ぶんだけ復元する(重複でスキップした店には足さない)。
    const visitInserts: (typeof visits.$inferInsert)[] = [];
    for (const v of bundle.visits) {
      const restaurantId = refToId.get(v.restaurantRef);
      if (!restaurantId) continue;
      visitInserts.push({
        id: newId(),
        ownerId,
        restaurantId,
        visitedAt: v.visitedAt,
        rating: v.rating,
        memo: v.memo,
        companion: v.companion,
        revisit: v.revisit,
        photoUri: resolveOrCount(v.photoImage),
        createdAt: v.createdAt ?? now,
      });
    }
    for (let i = 0; i < visitInserts.length; i += CHUNK_SIZE) {
      await this.db.insert(visits).values(visitInserts.slice(i, i + CHUNK_SIZE));
    }

    const draftCounts = await this.restoreDrafts(
      ownerId,
      batchId,
      now,
      labels,
      (bundle.drafts ?? []).map((draft) => ({
        id: draft.ref,
        memo: draft.memo,
        urls: draft.urls,
        sourceType: draft.sourceType,
        listName: draft.listName,
        form: parseDraftForm(draft.form),
        imageId: draft.image,
        createdAt: draft.createdAt,
        updatedAt: draft.updatedAt,
      })),
      resolveOrCount,
    );

    const result = await this.finishBatch(batchId, toInsert.length, skipped, failed, draftCounts);
    return missingImages > 0 ? { ...result, missingImages } : result;
  }

  /**
   * 下書きの復元 (docs/specs/drafts.md #バックアップと復元)。元のIDで照合し、同じ内容はスキップ、
   * 違う内容は競合として数えて既存分を残す。別IDの同文メモはまとめない。
   * resolveImage が無い(CSV)ときは画像の有無を比べない。
   */
  private async restoreDrafts(
    ownerId: string,
    batchId: string,
    now: string,
    labels: LabelMaps,
    records: BackupDraftRecord[],
    resolveImage?: (imageId: string | undefined) => string | undefined,
  ): Promise<{ created: number; skipped: number; conflicts: number }> {
    const counts = { created: 0, skipped: 0, conflicts: 0 };
    if (records.length === 0) return counts;

    const ids = [...new Set(records.map((record) => record.id))];
    const existing = new Map<string, typeof drafts.$inferSelect>();
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const rows = await this.db
        .select()
        .from(drafts)
        .where(inArray(drafts.id, ids.slice(i, i + CHUNK_SIZE)));
      for (const row of rows) existing.set(row.id, row);
    }

    for (const record of records) {
      const current = existing.get(record.id);
      if (current && current.ownerId === ownerId) {
        const same =
          draftFingerprint({
            memo: current.memo ?? undefined,
            urls: current.urls ? (JSON.parse(current.urls) as string[]) : [],
            form: current.formData ? parseDraftForm(JSON.parse(current.formData)) : undefined,
            hasImage: !!resolveImage && !!current.imagePath,
          }) === draftFingerprint({ ...record, hasImage: !!resolveImage && !!record.imageId });
        if (same) counts.skipped += 1;
        else counts.conflicts += 1;
        continue;
      }

      const imagePath = resolveImage?.(record.imageId);
      if (!hasDraftContent({ ...record, imageUri: imagePath })) {
        // 写真を戻せず中身が残らない下書きは、空の行にしない。
        counts.skipped += 1;
        continue;
      }
      const listId = record.listName
        ? await this.ensureLabel(labels.lists, record.listName, (id) =>
            this.db
              .insert(lists)
              .values({ id, ownerId, name: record.listName!, createdAt: now, updatedAt: now }),
          )
        : null;
      const createdAt = record.createdAt ?? now;
      const row: typeof drafts.$inferInsert = {
        id: current ? newId() : record.id, // 別の所有者が使っているIDは引き継がない
        ownerId,
        memo: record.memo ?? null,
        imagePath: imagePath ?? null,
        urls: record.urls.length > 0 ? JSON.stringify(record.urls) : null,
        sourceType:
          record.sourceType && SOURCE_TYPES.includes(record.sourceType)
            ? record.sourceType
            : detectSourceType(record.urls[0]),
        listId,
        formData: record.form ? JSON.stringify(relinkFormLabels(record.form, labels)) : null,
        importBatchId: batchId,
        createdAt,
        updatedAt: record.updatedAt ?? createdAt,
      };
      const [inserted] = await this.db.insert(drafts).values(row).returning();
      existing.set(record.id, inserted);
      counts.created += 1;
    }
    return counts;
  }

  async undoBatch(batchId: string): Promise<void> {
    return withTransaction(this.db, () => this.runUndoBatch(batchId));
  }

  private async runUndoBatch(batchId: string): Promise<void> {
    const ownerId = await this.ownerId();
    // このバッチで新規作成した店舗のみ削除(既存だった重複は import_batch_id を持たない)。
    // 復元で作られたジャンル/エリア/タグのマスタは残す(他店にも付きうるため)。
    await this.db
      .delete(restaurants)
      .where(and(eq(restaurants.ownerId, ownerId), eq(restaurants.importBatchId, batchId)));
    await this.db
      .delete(drafts)
      .where(and(eq(drafts.ownerId, ownerId), eq(drafts.importBatchId, batchId)));
    await this.db
      .delete(importBatches)
      .where(and(eq(importBatches.ownerId, ownerId), eq(importBatches.id, batchId)));
  }

  // --- 内部ヘルパ ---

  private async loadDedupSets(
    ownerId: string,
  ): Promise<{ existingUrls: Set<string>; existingNames: Set<string> }> {
    const existing = await this.db
      .select({ normalizedUrl: restaurants.normalizedUrl, name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    return {
      existingUrls: new Set(
        existing.map((r) => r.normalizedUrl).filter((v): v is string => !!v),
      ),
      // 表記揺れを吸収した検索キーではなく、店名そのもので比べる(別の店を取りこぼさない)。
      existingNames: new Set(existing.map((r) => strictNameKey(r.name)).filter((v) => v.length > 0)),
    };
  }

  /**
   * バックアップの復元での重複判定。端末にもともとある店とだけ比べる。
   * 「別のお店として保存」した同じURL・同じ店名の店はファイル内に複数あるのが正しいので、
   * ファイル内の重複としては落とさない(落とすと復元で店と訪問を失う)。
   */
  private isAlreadySaved(
    normalizedUrl: string | undefined,
    name: string,
    existingUrls: Set<string>,
    existingNames: Set<string>,
  ): boolean {
    return normalizedUrl
      ? existingUrls.has(normalizedUrl)
      : existingNames.has(strictNameKey(name));
  }

  /** Takeout の取り込みでの重複判定。端末にある店に加えて、ファイル内の重複もまとめる。 */
  private isDuplicate(
    normalizedUrl: string | undefined,
    name: string,
    existingUrls: Set<string>,
    existingNames: Set<string>,
    seenUrls: Set<string>,
    seenNames: Set<string>,
  ): boolean {
    // 重複判定: URL があれば normalized_url、無ければ店名の完全一致。
    if (normalizedUrl) {
      if (existingUrls.has(normalizedUrl) || seenUrls.has(normalizedUrl)) return true;
      seenUrls.add(normalizedUrl);
      return false;
    }
    const nameKey = strictNameKey(name);
    if (existingNames.has(nameKey) || seenNames.has(nameKey)) return true;
    seenNames.add(nameKey);
    return false;
  }

  private async createBatch(ownerId: string, label: string, now: string): Promise<string> {
    const batchId = newId();
    await this.db.insert(importBatches).values({
      id: batchId,
      ownerId,
      sourceLabel: label,
      createdCount: 0,
      skippedCount: 0,
      createdAt: now,
    });
    return batchId;
  }

  private async insertChunked(toInsert: (typeof restaurants.$inferInsert)[]): Promise<void> {
    for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurants).values(toInsert.slice(i, i + CHUNK_SIZE));
    }
  }

  private async finishBatch(
    batchId: string,
    created: number,
    skipped: number,
    failed: number,
    draftCounts?: NonNullable<ImportResult["drafts"]>,
  ): Promise<ImportResult> {
    await this.db
      .update(importBatches)
      .set({
        createdCount: created,
        skippedCount: skipped,
        draftCount: draftCounts?.created ?? 0,
      })
      .where(eq(importBatches.id, batchId));
    const result: ImportResult = { batchId, created, skipped, failed };
    if (draftCounts && Object.values(draftCounts).some((count) => count > 0)) {
      result.drafts = draftCounts;
    }
    return result;
  }

  private async loadLabelMaps(ownerId: string): Promise<LabelMaps> {
    const [genreRows, areaRows, tagRows, listRows] = await Promise.all([
      this.db.select({ id: genres.id, name: genres.name }).from(genres).where(eq(genres.ownerId, ownerId)),
      this.db.select({ id: areas.id, name: areas.name }).from(areas).where(eq(areas.ownerId, ownerId)),
      this.db.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.ownerId, ownerId)),
      this.db.select({ id: lists.id, name: lists.name }).from(lists).where(eq(lists.ownerId, ownerId)),
    ]);
    const toMap = (list: { id: string; name: string }[]) =>
      new Map(list.map((r) => [r.name.trim().toLocaleLowerCase(), r.id]));
    return {
      genres: toMap(genreRows),
      areas: toMap(areaRows),
      tags: toMap(tagRows),
      lists: toMap(listRows),
    };
  }

  /**
   * 復元した店舗にジャンル/エリア/タグ/リストを結び直す。名前で既存を引き、無ければ新規作成する。
   */
  private async restoreLabels(
    ownerId: string,
    now: string,
    labels: LabelMaps,
    links: { restaurantId: string; record: LabelNames }[],
  ): Promise<void> {
    const genreLinks: { restaurantId: string; genreId: string }[] = [];
    const areaLinks: { restaurantId: string; areaId: string }[] = [];
    const tagLinks: { restaurantId: string; tagId: string }[] = [];
    const listLinks: { restaurantId: string; listId: string; addedAt: string }[] = [];

    for (const { restaurantId, record } of links) {
      for (const name of record.genres) {
        const genreId = await this.ensureLabel(labels.genres, name, (id) =>
          this.db.insert(genres).values({ id, ownerId, name, createdAt: now }),
        );
        genreLinks.push({ restaurantId, genreId });
      }
      for (const name of record.areas) {
        const areaId = await this.ensureLabel(labels.areas, name, (id) =>
          this.db.insert(areas).values({ id, ownerId, name, createdAt: now }),
        );
        areaLinks.push({ restaurantId, areaId });
      }
      for (const name of record.tags) {
        const tagId = await this.ensureLabel(labels.tags, name, (id) =>
          this.db
            .insert(tags)
            .values({ id, ownerId, name, category: "custom", createdAt: now }),
        );
        tagLinks.push({ restaurantId, tagId });
      }
      for (const name of new Set(record.lists)) {
        // リストは Pro 機能だが、復元ではデータを落とさない(作成数の上限も設けない)。
        const listId = await this.ensureLabel(labels.lists, name, (id) =>
          this.db.insert(lists).values({ id, ownerId, name, createdAt: now, updatedAt: now }),
        );
        listLinks.push({ restaurantId, listId, addedAt: now });
      }
    }

    for (let i = 0; i < genreLinks.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantGenres).values(genreLinks.slice(i, i + CHUNK_SIZE));
    }
    for (let i = 0; i < areaLinks.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantAreas).values(areaLinks.slice(i, i + CHUNK_SIZE));
    }
    for (let i = 0; i < tagLinks.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantTags).values(tagLinks.slice(i, i + CHUNK_SIZE));
    }
    for (let i = 0; i < listLinks.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantLists).values(listLinks.slice(i, i + CHUNK_SIZE));
    }
  }

  private async ensureLabel(
    map: Map<string, string>,
    name: string,
    insert: (id: string) => Promise<unknown>,
  ): Promise<string> {
    const key = name.trim().toLocaleLowerCase();
    const existing = map.get(key);
    if (existing) return existing;
    const id = newId();
    await insert(id);
    map.set(key, id);
    return id;
  }
}

/** 入力途中のフォームのラベルを、復元先の同じ名前のラベルへ結び直す。無ければ名前だけ残す。 */
function relinkFormLabels(form: DraftForm, labels: LabelMaps): DraftForm {
  const relink = (items: DraftLabel[] | undefined, map: Map<string, string>) =>
    items?.map((item) => ({
      ...item,
      id: map.get(item.name.trim().toLocaleLowerCase()) ?? item.id,
    }));
  return {
    ...form,
    genres: relink(form.genres, labels.genres),
    areas: relink(form.areas, labels.areas),
    tags: relink(form.tags, labels.tags),
    lists: relink(form.lists, labels.lists),
  };
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(max, Math.max(min, n));
}
