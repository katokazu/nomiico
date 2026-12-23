import { SqliteAreaRepository } from "./areaRepository";
import { db } from "./client";
import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteDraftRepository } from "./draftRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteImportRepository } from "./importRepository";
import { SqliteListRepository } from "./listRepository";
import { getOwnerId } from "./ownerId";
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
 * 画面/サービス層はこれ経由でのみ永続化に触れる。
 */
const settingsRepository = new SqliteSettingsRepository(db);

const listRepository = new SqliteListRepository(db, getOwnerId);

// 候補抽出・一覧・検索は、いま選んでいるリストに絞る(docs/specs/lists.md)。
const restaurantRepository = new SqliteRestaurantRepository(db, getOwnerId, () =>
  listRepository.getActiveListId(),
);

export const localSqliteRepository = {
  restaurants: restaurantRepository,
  drafts: new SqliteDraftRepository(db, getOwnerId),
  tags: new SqliteTagRepository(db, getOwnerId),
  genres: new SqliteGenreRepository(db, getOwnerId),
  areas: new SqliteAreaRepository(db, getOwnerId),
  lists: listRepository,
  visits: new SqliteVisitRepository(db),
  settings: settingsRepository,
  savedSearches: new SqliteSavedSearchRepository(db),
  viewHistory: new SqliteViewHistoryRepository(db),
  stats: new SqliteStatsRepository(db, getOwnerId),
  imports: new SqliteImportRepository(db, getOwnerId, () => listRepository.getActiveListId()),
  decisions: new SqliteDecisionRepository(db, restaurantRepository),
  /**
   * 複数リポジトリにまたがる一連の書き込みを1コミットにまとめる
   * (src/data/sqlite/transaction.ts)。店舗保存やまとめて操作のように
   * 「ユーザーから見て1操作」の書き込みを囲む用途に限る。ネスト不可。
   */
  transaction: <T>(task: () => Promise<T>): Promise<T> => withTransaction(db, task),
};
