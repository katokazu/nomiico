import { SqliteAreaRepository } from "./areaRepository";
import { db } from "./client";
import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteImportRepository } from "./importRepository";
import { SqliteRestaurantRepository } from "./restaurantRepository";
import { SqliteSavedSearchRepository } from "./savedSearchRepository";
import { SqliteSettingsRepository } from "./settingsRepository";
import { SqliteTagRepository } from "./tagRepository";
import { SqliteViewHistoryRepository } from "./viewHistoryRepository";
import { SqliteVisitRepository } from "./visitRepository";

/**
 * 端末ローカルSQLite実装のまとめ (docs/architecture/overview.md #Layers `LocalSqliteRepository`)。
 * 画面/サービス層はこれ経由でのみ永続化に触れる。
 */
const restaurantRepository = new SqliteRestaurantRepository(db);

export const localSqliteRepository = {
  restaurants: restaurantRepository,
  tags: new SqliteTagRepository(db),
  genres: new SqliteGenreRepository(db),
  areas: new SqliteAreaRepository(db),
  visits: new SqliteVisitRepository(db),
  settings: new SqliteSettingsRepository(db),
  savedSearches: new SqliteSavedSearchRepository(db),
  viewHistory: new SqliteViewHistoryRepository(db),
  imports: new SqliteImportRepository(db),
  decisions: new SqliteDecisionRepository(db, restaurantRepository),
};
