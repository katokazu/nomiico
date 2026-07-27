import { SqliteAreaRepository } from "./areaRepository";
import { db } from "./client";
import { SqliteDecisionRepository } from "./decisionRepository";
import { SqliteGenreRepository } from "./genreRepository";
import { SqliteImportRepository } from "./importRepository";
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

// Pro判定はローカルにキャッシュしたエンタイトルメントを唯一の窓口経由で読む
// (docs/adr/0009-billing-and-entitlement.md)。ラベル作成上限ゲートはこのプロバイダを参照する
// (店舗そのものと殿堂入りは上限なし、docs/specs/pro-features.md)。
const isPro = async () => (await settingsRepository.getSettings()).proEntitlement;

const restaurantRepository = new SqliteRestaurantRepository(db, getOwnerId);

export const localSqliteRepository = {
  restaurants: restaurantRepository,
  tags: new SqliteTagRepository(db, getOwnerId, isPro),
  genres: new SqliteGenreRepository(db, getOwnerId, isPro),
  areas: new SqliteAreaRepository(db, getOwnerId, isPro),
  visits: new SqliteVisitRepository(db),
  settings: settingsRepository,
  savedSearches: new SqliteSavedSearchRepository(db),
  viewHistory: new SqliteViewHistoryRepository(db),
  stats: new SqliteStatsRepository(db, getOwnerId),
  imports: new SqliteImportRepository(db, getOwnerId),
  decisions: new SqliteDecisionRepository(db, restaurantRepository),
  /**
   * 複数リポジトリにまたがる一連の書き込みを1コミットにまとめる
   * (src/data/sqlite/transaction.ts)。店舗保存やまとめて操作のように
   * 「ユーザーから見て1操作」の書き込みを囲む用途に限る。ネスト不可。
   */
  transaction: <T>(task: () => Promise<T>): Promise<T> => withTransaction(db, task),
};
