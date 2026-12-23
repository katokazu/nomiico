import { SqliteAreaRepository } from "./areaRepository";
import type { db as Database } from "./client";
import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteDraftRepository } from "./draftRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteImageReferenceRepository } from "./imageReferenceRepository";
import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { SqliteRestaurantMergeRepository } from "./restaurantMergeRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteSavedSearchRepository } from "./savedSearchRepository";
import { SqliteSettingsRepository } from "./settingsRepository";
import { SqliteStatsRepository } from "./statsRepository";
import { SqliteTagRepository } from "./tagRepository";
import { withTransaction } from "./transaction";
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
  const activeListId = () => lists.getActiveListId();
  // 候補抽出・一覧・検索は、いま選んでいるリストに絞る(docs/specs/lists.md)。
  const restaurants = new SqliteRestaurantRepository(db, ownerId, activeListId);

  return {
    restaurants,
    merges: new SqliteRestaurantMergeRepository(db, ownerId),
    drafts: new SqliteDraftRepository(db, ownerId),
    tags: new SqliteTagRepository(db, ownerId),
    genres: new SqliteGenreRepository(db, ownerId),
    areas: new SqliteAreaRepository(db, ownerId),
    lists,
    visits: new SqliteVisitRepository(db, ownerId),
    settings: new SqliteSettingsRepository(db, ownerId),
    savedSearches: new SqliteSavedSearchRepository(db, ownerId),
    viewHistory: new SqliteViewHistoryRepository(db, ownerId),
    images: new SqliteImageReferenceRepository(db),
    stats: new SqliteStatsRepository(db, ownerId),
    imports: new SqliteImportRepository(db, ownerId, activeListId),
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
