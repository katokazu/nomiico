import { and, eq, inArray, isNull, lt } from "drizzle-orm";

import type { ImportRepository } from "@/data/repository";
import { draftFingerprint, hasDraftContent, parseDraftForm } from "@/domain/draft";
import type {
  DraftForm,
  DraftLabel,
  ImportPreview,
  ImportResult,
  ParsedRow,
  SourceType,
} from "@/domain/models";
import { toPhoto, type RestaurantPhoto } from "@/domain/photos";
import type { LabelKind } from "@/domain/criteriaParts";
import type { PinRecord } from "@/domain/pins";
import { buildSearchText, normalizeSearchText, strictNameKey } from "@/domain/searchText";
import { detectSourceType, hostOf, tryNormalizeUrl } from "@/domain/urlNormalize";
import type { BackupBundle, BundlePhoto, BundleRestaurant } from "@/services/backup/bundle";
import type { BundleLabel } from "@/services/backup/setup";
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
import { serializeForm } from "./draftRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { photoRows } from "./photoRows";
import {
  areas,
  decisionSessions,
  drafts,
  genres,
  importBatches,
  lists,
  pinTypes,
  restaurantAreas,
  restaurantGenres,
  restaurantLists,
  restaurantPhotos,
  restaurantPins,
  restaurantTags,
  restaurants,
  tags,
  visits,
} from "./schema";
import { SqliteSetupRepository, type LabelResolver } from "./setupRepository";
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
  pins?: PinRecord[];
}

type LabelMaps = Record<keyof LabelNames, Map<string, string>>;

type SavedPlace = "live" | "trash";
interface SavedKeys {
  urls: Map<string, SavedPlace>;
  names: Map<string, SavedPlace>;
}

/** 復元する店の振り分け。プレビューと復元で同じものを使い、予定と実績を食い違わせない。 */
interface RestorePlan<T> {
  accepted: { record: T; normalizedUrl?: string }[];
  drafts: BackupDraftRecord[];
  skipped: number;
  inTrash: number;
  failed: number;
}

function emptyPlan<T>(): RestorePlan<T> {
  return { accepted: [], drafts: [], skipped: 0, inTrash: 0, failed: 0 };
}

function toPreview<T>(
  plan: RestorePlan<T>,
  draftPlan: { accepted: unknown[]; skipped: number; conflicts: number },
  visitCounts: ImportPreview["visits"],
  images: ImportPreview["images"],
): ImportPreview {
  const toCreate = plan.accepted.length;
  return {
    restaurants: {
      total: toCreate + plan.skipped + plan.inTrash,
      toCreate,
      duplicate: plan.skipped,
      inTrash: plan.inTrash,
      failed: plan.failed,
    },
    visits: visitCounts,
    drafts: {
      total: plan.drafts.length,
      toCreate: draftPlan.accepted.length,
      duplicate: draftPlan.skipped,
      conflicts: draftPlan.conflicts,
    },
    images,
  };
}

/**
 * CSV 一括取り込み (docs/specs/csv-import.md)。
 * 「散らばった行きたいを集約する」核心機能。入口は2種類:
 * - importBatch: Google Takeout 形式(店名/URL/メモのみ)。
 * - importBackup: 本アプリの書き出しCSV(全項目)からの復元。
 * 外部サイトのメタデータ補完は行わない。
 */
export class SqliteImportRepository implements ImportRepository {
  private readonly setup: SqliteSetupRepository;

  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
    /** Takeout 取り込みの新しい店を入れる、いま選んでいるリスト(docs/specs/lists.md)。 */
    private readonly autoAddList: ActiveListProvider = async () => null,
  ) {
    this.setup = new SqliteSetupRepository(db, ownerId);
  }

  async parseCsv(fileContent: string): Promise<ParsedRow[]> {
    const { rows } = parseCsvWithHeader(fileContent);
    return rows.map((raw) => ({ raw }));
  }

  /**
   * 取り込みは数百〜数千件のINSERTになる。1文ごとの暗黙コミットを避けるため
   * バッチ作成から件数確定までを1トランザクションで囲む。
   * 途中で落ちた場合も中途半端なバッチが残らない。
   */
  async importBatch(rows: ParsedRow[], mapping: Record<string, string>): Promise<ImportResult> {
    return withTransaction(this.db, () => this.runImportBatch(rows, mapping));
  }

  private async runImportBatch(
    rows: ParsedRow[],
    mapping: Record<string, string>,
  ): Promise<ImportResult> {
    const ownerId = await this.ownerId();
    const now = nowIso();
    const map = mapping as ImportColumnMapping;

    const saved = await this.loadSavedKeys(ownerId);
    const batchId = await this.createBatch(ownerId, "csv", now);

    const seenUrls = new Set<string>();
    const seenNames = new Set<string>();
    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    let skipped = 0;
    let inTrash = 0;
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

        const match = this.findSaved(normalizedUrl, name, saved);
        if (match === "trash") {
          inTrash += 1;
          continue;
        }
        if (match || this.isSeen(normalizedUrl, name, seenUrls, seenNames)) {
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
    const addedToList = await this.addToActiveList(
      toInsert.map((row) => row.id),
      now,
    );
    const result = await this.finishBatch(batchId, toInsert.length, skipped, inTrash, failed);
    return addedToList ? { ...result, addedToList } : result;
  }

  private async addToActiveList(restaurantIds: string[], now: string): Promise<string | undefined> {
    const list = await this.autoAddList();
    if (!list || restaurantIds.length === 0) return undefined;
    for (let i = 0; i < restaurantIds.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantLists).values(
        restaurantIds.slice(i, i + CHUNK_SIZE).map((restaurantId) => ({
          restaurantId,
          listId: list.id,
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

    const plan = this.planBackup(rows, await this.loadSavedKeys(ownerId));
    const labels = await this.loadLabelMaps(ownerId);
    const batchId = await this.createBatch(ownerId, "backup", now);

    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    // 復元は店舗行の挿入後にラベルを結び直す。店舗IDと名前解決を対で保持する。
    const links: { restaurantId: string; record: BackupRecord }[] = [];

    for (const { record, normalizedUrl } of plan.accepted) {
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
        nickname: record.nickname,
        searchNickname: normalizeSearchText(record.nickname),
        emoji: record.emoji,
        urlLabels: record.urlLabels ? JSON.stringify(record.urlLabels) : undefined,
        businessStatus: record.businessStatus,
        pinnedAt: record.pinnedAt,
        pinReleaseKind: record.pinRelease?.kind,
        pinExpiresAt: record.pinRelease?.expiresAt,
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
    }

    await this.insertChunked(toInsert);
    await this.restoreLabels(ownerId, now, labels, links);
    const draftCounts = await this.restoreDrafts(ownerId, batchId, now, labels, plan.drafts);
    return this.finishBatch(
      batchId,
      toInsert.length,
      plan.skipped,
      plan.inTrash,
      plan.failed,
      draftCounts,
    );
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

    const plan = this.planFullBackup(bundle, await this.loadSavedKeys(ownerId));
    const labels = await this.loadLabelMaps(ownerId);
    const batchId = await this.createBatch(ownerId, "full-backup", now);

    const toInsert: (typeof restaurants.$inferInsert)[] = [];
    const pinIds = new Map<string, string>();
    for (const type of bundle.pinTypes ?? []) {
      pinIds.set(type.id, await this.ensurePinType(ownerId, now, labels.pins, type));
    }
    // 見た目を決めたリストを先に作り、あとで店を結ぶときに同じ名前のものを使う。
    for (const list of bundle.setup?.lists ?? []) {
      await this.ensureList(ownerId, now, labels.lists, list);
    }
    const links: { restaurantId: string; record: LabelNames }[] = [];
    const refToId = new Map<string, string>();
    const photoInserts: (typeof restaurantPhotos.$inferInsert)[] = [];
    let missingImages = bundle.missingImages ?? 0;
    const resolveOrCount = (imageId: string | undefined): string | undefined => {
      if (!imageId) return undefined;
      const uri = resolveImage(imageId);
      if (!uri) missingImages += 1;
      return toStoredImagePath(uri);
    };

    for (const { record: r, normalizedUrl } of plan.accepted) {
      const name = r.name.trim();
      const id = newId();
      // 登録画像はフルバックアップに同梱したローカル画像を展開先へ復元する。
      const photos = photoRows(id, resolvePhotos(bundlePhotos(r), resolveOrCount));
      photoInserts.push(...photos);
      toInsert.push({
        id,
        ownerId,
        name,
        searchName: normalizeSearchText(name),
        searchText: buildSearchText(r),
        sourceUrl: r.sourceUrl,
        sourceType: detectSourceType(r.sourceUrl),
        normalizedUrl,
        extraUrls: r.extraUrls && r.extraUrls.length > 0 ? JSON.stringify(r.extraUrls) : undefined,
        thumbnailUrl: photos[0]?.path,
        address: r.address,
        nearestStation: r.nearestStation,
        priceRange: r.priceRange,
        memo: r.memo,
        phone: r.phone,
        nickname: r.nickname,
        searchNickname: normalizeSearchText(r.nickname),
        emoji: r.emoji,
        urlLabels: r.urlLabels ? JSON.stringify(r.urlLabels) : undefined,
        businessStatus: parseBusinessStatus(r.businessStatus),
        pinnedAt: r.pinnedAt,
        pinReleaseKind: r.pinRelease?.kind,
        pinExpiresAt: r.pinRelease?.expiresAt,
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
          pins: r.pins ?? [],
        },
      });
      refToId.set(r.ref, id);
    }

    await this.insertChunked(toInsert);
    await this.restoreLabels(ownerId, now, labels, links);

    for (let i = 0; i < photoInserts.length; i += CHUNK_SIZE) {
      await this.db.insert(restaurantPhotos).values(photoInserts.slice(i, i + CHUNK_SIZE));
    }

    const resolver: LabelResolver = {
      pins: pinIds,
      label: (kind, label) => this.ensureMaster(ownerId, now, labels, kind, label),
      list: (label) => this.ensureList(ownerId, now, labels.lists, label),
    };
    const decisions = bundle.decisions ?? [];
    const mapCriteria = await this.setup.buildCriteriaMapper(bundle.setup, decisions, resolver);
    const sessionIds = await this.setup.restoreDecisions(decisions, refToId, mapCriteria);
    const addedSettings = bundle.setup
      ? await this.setup.restoreSetup(bundle.setup, mapCriteria, resolver)
      : 0;

    // 訪問記録は新規作成した店舗ぶんだけ復元する(重複でスキップした店には足さない)。
    const visitInserts: (typeof visits.$inferInsert)[] = [];
    for (const v of bundle.visits) {
      const restaurantId = refToId.get(v.restaurantRef);
      if (!restaurantId) continue;
      visitInserts.push({
        id: newId(),
        ownerId,
        restaurantId,
        decisionSessionId: v.decisionRef && sessionIds.get(v.decisionRef),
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
      plan.drafts,
      resolveOrCount,
    );

    const result = await this.finishBatch(
      batchId,
      toInsert.length,
      plan.skipped,
      plan.inTrash,
      plan.failed,
      draftCounts,
    );
    return {
      ...result,
      ...(missingImages > 0 && { missingImages }),
      ...(sessionIds.size > 0 && { decisions: sessionIds.size }),
      ...(addedSettings > 0 && { addedSettings }),
    };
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
    const plan = await this.planDrafts(ownerId, records, resolveImage);
    for (const { record, imagePath, form, id } of plan.accepted) {
      const listId = record.listName
        ? await this.ensureList(ownerId, now, labels.lists, { name: record.listName })
        : null;
      const createdAt = record.createdAt ?? now;
      const row: typeof drafts.$inferInsert = {
        id,
        ownerId,
        memo: record.memo ?? null,
        imagePath: imagePath ?? null,
        urls: record.urls.length > 0 ? JSON.stringify(record.urls) : null,
        sourceType:
          record.sourceType && SOURCE_TYPES.includes(record.sourceType)
            ? record.sourceType
            : detectSourceType(record.urls[0]),
        listId,
        formData: serializeForm(form && relinkFormLabels(form, labels)),
        importBatchId: batchId,
        createdAt,
        updatedAt: record.updatedAt ?? createdAt,
      };
      await this.db.insert(drafts).values(row);
    }
    return { created: plan.accepted.length, skipped: plan.skipped, conflicts: plan.conflicts };
  }

  /** 下書きを追加・重複・競合に分ける。読み取りだけで、復元とプレビューの両方が使う。 */
  private async planDrafts(
    ownerId: string,
    records: BackupDraftRecord[],
    resolveImage?: (imageId: string | undefined) => string | undefined,
  ): Promise<{
    accepted: { record: BackupDraftRecord; form?: DraftForm; imagePath?: string; id: string }[];
    skipped: number;
    conflicts: number;
  }> {
    const accepted: { record: BackupDraftRecord; form?: DraftForm; imagePath?: string; id: string }[] = [];
    let skipped = 0;
    let conflicts = 0;
    const ids = [...new Set(records.map((record) => record.id))];
    const fingerprints = new Map<string, string>();
    const otherOwners = new Set<string>();
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const rows = await this.db
        .select()
        .from(drafts)
        .where(inArray(drafts.id, ids.slice(i, i + CHUNK_SIZE)));
      for (const row of rows) {
        if (row.ownerId !== ownerId) {
          otherOwners.add(row.id);
          continue;
        }
        fingerprints.set(
          row.id,
          draftFingerprint({
            memo: row.memo ?? undefined,
            urls: row.urls ? (JSON.parse(row.urls) as string[]) : [],
            form: row.formData ? parseDraftForm(JSON.parse(row.formData)) : undefined,
            hasImage: !!resolveImage && !!row.imagePath,
          }),
        );
      }
    }

    for (const record of records) {
      const fingerprint = draftFingerprint({
        ...record,
        hasImage: !!resolveImage && !!record.imageId,
      });
      const current = fingerprints.get(record.id);
      if (current !== undefined) {
        if (current === fingerprint) skipped += 1;
        else conflicts += 1;
        continue;
      }
      const imagePath = resolveImage?.(record.imageId);
      const photos = resolveImage ? resolvePhotos(record.photos ?? [], resolveImage) : [];
      const form =
        photos.length > 0 ? { ...(record.form ?? { version: 1 as const }), photos } : record.form;
      if (!hasDraftContent({ ...record, form, imageUri: imagePath })) {
        // 写真を戻せず中身が残らない下書きは、空の行にしない。
        skipped += 1;
        continue;
      }
      fingerprints.set(record.id, fingerprint);
      // 別の所有者が使っているIDは引き継がない。
      accepted.push({ record, imagePath, form, id: otherOwners.has(record.id) ? newId() : record.id });
    }
    return { accepted, skipped, conflicts };
  }

  async previewBackup(rows: ParsedRow[]): Promise<ImportPreview> {
    const ownerId = await this.ownerId();
    const plan = this.planBackup(rows, await this.loadSavedKeys(ownerId));
    const draftPlan = await this.planDrafts(ownerId, plan.drafts);
    return toPreview(plan, draftPlan, { total: 0, toCreate: 0 }, { ids: [], missing: 0 });
  }

  async previewFullBackup(bundle: BackupBundle): Promise<ImportPreview> {
    const ownerId = await this.ownerId();
    const plan = this.planFullBackup(bundle, await this.loadSavedKeys(ownerId));
    const wanted = new Set<string>();
    let missing = bundle.missingImages ?? 0;
    const resolve = (imageId: string | undefined): string | undefined => {
      if (!imageId) return undefined;
      if (!Object.hasOwn(bundle.images, imageId)) {
        missing += 1;
        return undefined;
      }
      wanted.add(imageId);
      return imageId;
    };
    const refs = new Set(plan.accepted.map(({ record }) => record.ref));
    plan.accepted.forEach(({ record }) =>
      bundlePhotos(record).forEach((photo) => resolve(photo.image)),
    );
    const restoredVisits = bundle.visits.filter((visit) => refs.has(visit.restaurantRef));
    restoredVisits.forEach((visit) => resolve(visit.photoImage));
    const draftPlan = await this.planDrafts(ownerId, plan.drafts, resolve);
    const decisions = bundle.decisions ?? [];
    return {
      ...toPreview(
        plan,
        draftPlan,
        { total: bundle.visits.length, toCreate: restoredVisits.length },
        { ids: [...wanted], missing },
      ),
      decisions: {
        total: decisions.length,
        toCreate: decisions.filter(({ restaurantRef }) => refs.has(restaurantRef)).length,
      },
    };
  }

  private planBackup(rows: ParsedRow[], saved: SavedKeys): RestorePlan<BackupRecord> {
    const plan: RestorePlan<BackupRecord> = emptyPlan();
    for (const { raw } of rows) {
      // 下書きの行は店名が空でも復元する(docs/specs/drafts.md D4)。
      if (isDraftRow(raw)) {
        const draft = parseBackupDraftRow(raw);
        if (draft) plan.drafts.push(draft);
        else plan.failed += 1;
        continue;
      }
      const record = parseBackupRow(raw);
      if (record) this.addToPlan(plan, record, saved);
      else plan.skipped += 1;
    }
    return plan;
  }

  private planFullBackup(bundle: BackupBundle, saved: SavedKeys): RestorePlan<BundleRestaurant> {
    const plan: RestorePlan<BundleRestaurant> = emptyPlan();
    for (const record of bundle.restaurants) {
      if (record.name?.trim()) this.addToPlan(plan, record, saved);
      else plan.skipped += 1;
    }
    plan.drafts = (bundle.drafts ?? []).map((draft) => ({
      id: draft.ref,
      memo: draft.memo,
      urls: draft.urls,
      sourceType: draft.sourceType,
      listName: draft.listName,
      form: parseDraftForm(draft.form),
      imageId: draft.image,
      photos: draft.photos,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    }));
    return plan;
  }

  private addToPlan<T extends { name: string; sourceUrl?: string }>(
    plan: RestorePlan<T>,
    record: T,
    saved: SavedKeys,
  ): void {
    const normalizedUrl = tryNormalizeUrl(record.sourceUrl);
    const match = this.findSaved(normalizedUrl, record.name, saved);
    if (match === "trash") plan.inTrash += 1;
    else if (match) plan.skipped += 1;
    else plan.accepted.push({ record, normalizedUrl });
  }

  async undoBatch(batchId: string): Promise<void> {
    return withTransaction(this.db, () => this.runUndoBatch(batchId));
  }

  private async runUndoBatch(batchId: string): Promise<void> {
    const ownerId = await this.ownerId();
    // このバッチで新規作成した店舗のみ削除(既存だった重複は import_batch_id を持たない)。
    // 復元で作られたジャンル/エリア/タグのマスタは残す(他店にも付きうるため)。
    const inBatch = and(eq(restaurants.ownerId, ownerId), eq(restaurants.importBatchId, batchId));
    const decided = inArray(
      decisionSessions.decidedRestaurantId,
      this.db.select({ id: restaurants.id }).from(restaurants).where(inBatch),
    );
    const [batch] = await this.db
      .select({ createdAt: importBatches.createdAt })
      .from(importBatches)
      .where(and(eq(importBatches.ownerId, ownerId), eq(importBatches.id, batchId)));
    // 取り込みで戻した決定は一緒に消し、そのあとに決めた分は「削除した店」の履歴として残す。
    if (batch) {
      await this.db
        .delete(decisionSessions)
        .where(and(decided, lt(decisionSessions.completedAt, batch.createdAt)));
    }
    await this.db.update(decisionSessions).set({ decidedRestaurantId: null }).where(decided);
    await this.db.delete(restaurants).where(inBatch);
    await this.db
      .delete(drafts)
      .where(and(eq(drafts.ownerId, ownerId), eq(drafts.importBatchId, batchId)));
    await this.db
      .delete(importBatches)
      .where(and(eq(importBatches.ownerId, ownerId), eq(importBatches.id, batchId)));
  }

  // --- 内部ヘルパ ---

  /** 端末にある店の照合用の値。同じ店がゴミ箱の内外にあるときは、残っているほうを優先する。 */
  private async loadSavedKeys(ownerId: string): Promise<SavedKeys> {
    const existing = await this.db
      .select({
        normalizedUrl: restaurants.normalizedUrl,
        name: restaurants.name,
        deletedAt: restaurants.deletedAt,
      })
      .from(restaurants)
      .where(eq(restaurants.ownerId, ownerId));
    const saved: SavedKeys = { urls: new Map(), names: new Map() };
    const add = (map: SavedKeys["urls"], key: string | null, place: SavedPlace) => {
      if (key && map.get(key) !== "live") map.set(key, place);
    };
    for (const row of existing) {
      const place = row.deletedAt ? "trash" : "live";
      add(saved.urls, row.normalizedUrl, place);
      // 表記揺れを吸収した検索キーではなく、店名そのもので比べる(別の店を取りこぼさない)。
      add(saved.names, strictNameKey(row.name), place);
    }
    return saved;
  }

  /**
   * 端末にもともとある店との重複判定。URL があれば normalized_url、無ければ店名の完全一致。
   * バックアップの復元ではこれだけを使う。「別のお店として保存」した同じURL・同じ店名の店は
   * ファイル内に複数あるのが正しいので、ファイル内の重複としては落とさない
   * (落とすと復元で店と訪問を失う)。
   */
  private findSaved(
    normalizedUrl: string | undefined,
    name: string,
    saved: SavedKeys,
  ): SavedPlace | undefined {
    return normalizedUrl ? saved.urls.get(normalizedUrl) : saved.names.get(strictNameKey(name));
  }

  /** Takeout の取り込みで、ファイル内の重複もまとめる。 */
  private isSeen(
    normalizedUrl: string | undefined,
    name: string,
    seenUrls: Set<string>,
    seenNames: Set<string>,
  ): boolean {
    const [seen, key] = normalizedUrl
      ? [seenUrls, normalizedUrl]
      : [seenNames, strictNameKey(name)];
    if (seen.has(key)) return true;
    seen.add(key);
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
    inTrash: number,
    failed: number,
    draftCounts?: NonNullable<ImportResult["drafts"]>,
  ): Promise<ImportResult> {
    await this.db
      .update(importBatches)
      .set({
        createdCount: created,
        skippedCount: skipped + inTrash,
        draftCount: draftCounts?.created ?? 0,
      })
      .where(eq(importBatches.id, batchId));
    const result: ImportResult = { batchId, created, skipped, failed };
    if (inTrash > 0) result.inTrash = inTrash;
    if (draftCounts && Object.values(draftCounts).some((count) => count > 0)) {
      result.drafts = draftCounts;
    }
    return result;
  }

  private async loadLabelMaps(ownerId: string): Promise<LabelMaps> {
    const [genreRows, areaRows, tagRows, listRows, pinRows] = await Promise.all([
      this.db
        .select({ id: genres.id, name: genres.name })
        .from(genres)
        .where(eq(genres.ownerId, ownerId)),
      this.db
        .select({ id: areas.id, name: areas.name })
        .from(areas)
        .where(eq(areas.ownerId, ownerId)),
      this.db.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.ownerId, ownerId)),
      this.db
        .select({ id: lists.id, name: lists.name })
        .from(lists)
        .where(and(eq(lists.ownerId, ownerId), isNull(lists.rule))),
      this.db
        .select({ id: pinTypes.id, name: pinTypes.name })
        .from(pinTypes)
        .where(eq(pinTypes.ownerId, ownerId)),
    ]);
    const toMap = (list: { id: string; name: string }[]) =>
      new Map(list.map((r) => [r.name.trim().toLocaleLowerCase(), r.id]));
    return {
      genres: toMap(genreRows),
      areas: toMap(areaRows),
      tags: toMap(tagRows),
      lists: toMap(listRows),
      pins: toMap(pinRows),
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

    const pinLinks: (typeof restaurantPins.$inferInsert)[] = [];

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
          this.db.insert(tags).values({ id, ownerId, name, category: "custom", createdAt: now }),
        );
        tagLinks.push({ restaurantId, tagId });
      }
      for (const name of new Set(record.lists)) {
        // リストは Pro 機能だが、復元ではデータを落とさない(作成数の上限も設けない)。
        const listId = await this.ensureList(ownerId, now, labels.lists, { name });
        listLinks.push({ restaurantId, listId, addedAt: now });
      }
      for (const pin of record.pins ?? []) {
        const pinTypeId = await this.ensurePinType(ownerId, now, labels.pins, pin);
        pinLinks.push({
          restaurantId,
          pinTypeId,
          pinnedAt: pin.pinnedAt,
          releaseKind: pin.release.kind,
          expiresAt: pin.release.expiresAt,
        });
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
    for (let i = 0; i < pinLinks.length; i += CHUNK_SIZE) {
      await this.db
        .insert(restaurantPins)
        .values(pinLinks.slice(i, i + CHUNK_SIZE))
        .onConflictDoNothing();
    }
  }

  /** 条件やテンプレートが参照しているラベル。端末に同じ ID か名前があればそれを使う。 */
  private async ensureMaster(
    ownerId: string,
    now: string,
    labels: LabelMaps,
    kind: LabelKind,
    { id: sourceId, name, icon, color, category }: BundleLabel,
  ): Promise<string> {
    const map = kind === "genre" ? labels.genres : kind === "area" ? labels.areas : labels.tags;
    if ([...map.values()].includes(sourceId)) return sourceId;
    return this.ensureLabel(map, name, (id) => {
      const row = { id, ownerId, name, icon, color, createdAt: now };
      if (kind === "genre") return this.db.insert(genres).values(row);
      if (kind === "area") return this.db.insert(areas).values(row);
      return this.db.insert(tags).values({ ...row, category: category ?? "custom" });
    });
  }

  /** 手で店を入れるリスト。同じ名前のスマートリストがあれば、別の名前で作って所属を残す。 */
  private async ensureList(
    ownerId: string,
    now: string,
    map: Map<string, string>,
    { name, icon, color }: { name: string; icon?: string; color?: string },
  ): Promise<string> {
    return this.ensureLabel(map, name, async (id) => {
      const taken = await this.db
        .select({ name: lists.name })
        .from(lists)
        .where(eq(lists.ownerId, ownerId));
      const names = new Set(taken.map((row) => row.name));
      let free = name;
      for (let n = 1; names.has(free); n += 1) free = `${name}（復元${n > 1 ? n : ""}）`;
      await this.db.insert(lists).values({
        id,
        ownerId,
        name: free,
        icon,
        color,
        sortOrder: taken.length,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  private ensurePinType(
    ownerId: string,
    now: string,
    map: Map<string, string>,
    { name, color, icon }: Pick<PinRecord, "name" | "color" | "icon">,
  ): Promise<string> {
    // 同じ名前の種類が端末にあれば、端末の色とアイコンを優先する。
    return this.ensureLabel(map, name, (id) =>
      this.db
        .insert(pinTypes)
        .values({ id, ownerId, name, color, icon, sortOrder: map.size, createdAt: now }),
    );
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

/** 版2までのバンドルには、表紙の1枚だけが入っている。 */
function bundlePhotos(record: BundleRestaurant): BundlePhoto[] {
  if (record.photos) return record.photos;
  return record.thumbnailImage ? [{ image: record.thumbnailImage, focusX: 0.5, focusY: 0.5 }] : [];
}

function resolvePhotos(
  photos: BundlePhoto[],
  resolve: (imageId: string | undefined) => string | undefined,
): RestaurantPhoto[] {
  return photos.flatMap(({ image, focusX, focusY }) => {
    const uri = resolve(image);
    return uri ? [toPhoto(uri, focusX, focusY)] : [];
  });
}
