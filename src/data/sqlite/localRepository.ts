import { SqliteAreaRepository } from "./areaRepository";
import { SqliteBulkEditRepository } from "./bulkEditRepository";
import type { db as Database } from "./client";
import { SqliteConditionRepository } from "./conditionRepository";
import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteDiagnosticsRepository } from "./diagnosticsRepository";
import { SqliteDraftRepository } from "./draftRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteImageReferenceRepository } from "./imageReferenceRepository";
import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { SqlitePinRepository } from "./pinRepository";
import { SqliteRestaurantMergeRepository } from "./restaurantMergeRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteSavedSearchRepository } from "./savedSearchRepository";
import { SqliteSettingsRepository } from "./settingsRepository";
import { SqliteSetupRepository } from "./setupRepository";
import { SqliteStatsRepository } from "./statsRepository";
import { SqliteTagRepository } from "./tagRepository";
import { withTransaction } from "./transaction";
import { SqliteTrashRepository } from "./trashRepository";
import { SqliteViewHistoryRepository } from "./viewHistoryRepository";
import { SqliteVisitRepository } from "./visitRepository";

/**
 * 端末ローカルSQLite実装のまとめ (docs/architecture/overview.md #Layers `LocalSqliteRepository`)。
 * アプリは index.ts の1つだけを使う。複数リポジトリにまたがるサービスのテストは、
 * インメモリDBを渡して同じ組み立てを使う。
 */
export function createLocalSqliteRepository(
  db: typeof Database,
  ownerId: OwnerIdProvider = getOwnerId,
) {
  const lists = new SqliteListRepository(db, ownerId);
  const activeList = () => lists.getActiveList();
  // 候補抽出・一覧・検索は、いま選んでいるリストに絞る(docs/specs/lists.md)。
  const restaurants = new SqliteRestaurantRepository(db, ownerId, activeList);

  return {
    restaurants,
    merges: new SqliteRestaurantMergeRepository(db, ownerId),
    drafts: new SqliteDraftRepository(db, ownerId),
    tags: new SqliteTagRepository(db, ownerId),
    genres: new SqliteGenreRepository(db, ownerId),
    areas: new SqliteAreaRepository(db, ownerId),
    lists,
    bulkEdits: new SqliteBulkEditRepository(db, restaurants, ownerId),
    conditions: new SqliteConditionRepository(db, ownerId),
    pins: new SqlitePinRepository(db, ownerId),
    visits: new SqliteVisitRepository(db, ownerId),
    trash: new SqliteTrashRepository(db, ownerId),
    settings: new SqliteSettingsRepository(db, ownerId),
    savedSearches: new SqliteSavedSearchRepository(db, ownerId),
    viewHistory: new SqliteViewHistoryRepository(db, ownerId),
    images: new SqliteImageReferenceRepository(db, ownerId),
    diagnostics: new SqliteDiagnosticsRepository(db, ownerId),
    stats: new SqliteStatsRepository(db, ownerId),
    setup: new SqliteSetupRepository(db, ownerId),
    imports: new SqliteImportRepository(db, ownerId, () => lists.getAutoAddList()),
    decisions: new SqliteDecisionRepository(db, restaurants, ownerId),
    /**
     * 複数リポジトリにまたがる一連の書き込みを1コミットにまとめる
     * (src/data/sqlite/transaction.ts)。店舗保存やまとめて操作のように
     * 「ユーザーから見て1操作」の書き込みを囲む用途に限る。ネスト不可。
     */
    transaction: <T>(task: () => Promise<T>): Promise<T> => withTransaction(db, task),
  };
}

export type LocalSqliteRepository = ReturnType<typeof createLocalSqliteRepository>;
