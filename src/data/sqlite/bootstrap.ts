import { migrate } from "drizzle-orm/expo-sqlite/migrator";

import { db } from "./client";
import migrations from "./migrations/migrations";
import { getOwnerId } from "./ownerId";
import { localSqliteRepository } from "./index";

/**
 * アプリ起動時の初期化 (docs/database/schema.md #マイグレーション)。
 * 未適用マイグレーションの実行→匿名owner_idの解決→システムタグ/ジャンルのシードを順に行う。
 * 冪等なので毎起動呼び出してよいが、プリセットのシードはpresets_seeded_atで
 * ガードされ初回起動時のみ実行される。
 */
export async function bootstrapDatabase(): Promise<void> {
  await migrate(db, migrations);
  await getOwnerId();
  // 既定のuser_settings行を確実に作ってからマーカーを見る。
  await localSqliteRepository.settings.getSettings();
  if (!(await localSqliteRepository.settings.hasSeededPresets())) {
    await localSqliteRepository.tags.seedSystemTags();
    await localSqliteRepository.genres.seedSystemGenres();
    await localSqliteRepository.settings.markPresetsSeeded();
  }
}
