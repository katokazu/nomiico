import { migrate } from "drizzle-orm/expo-sqlite/migrator";

import { SEARCH_KEY_VERSION } from "@/domain/searchText";

import { db } from "./client";
import migrations from "./migrations/migrations";
import { getOwnerId } from "./ownerId";
import { localSqliteRepository } from "./index";
import { rebuildSearchKeys } from "./searchKeys";

/**
 * アプリ起動時の初期化 (docs/database/schema.md #マイグレーション)。
 * 未適用マイグレーションの実行→匿名owner_idの解決→システムタグ/ジャンルのシードを順に行う。
 * 冪等なので毎起動呼び出してよいが、プリセットのシードはpresets_seeded_atで
 * ガードされ初回起動時のみ実行される。
 */
let bootstrapping: Promise<void> | null = null;

/**
 * 起動時の初期化を 1 回にまとめる。アプリの起動とホーム画面ウィジェットの描画
 * (docs/specs/widget.md)が同時に呼んでも、マイグレーションを並行して走らせない。
 * 失敗したときは次の呼び出しでやり直せるよう、覚えた結果を捨てる。
 */
export function bootstrapDatabase(): Promise<void> {
  if (!bootstrapping) {
    bootstrapping = runBootstrap().catch((error: unknown) => {
      bootstrapping = null;
      throw error;
    });
  }
  return bootstrapping;
}

async function runBootstrap(): Promise<void> {
  await migrate(db, migrations);
  const ownerId = await getOwnerId();
  // 既定のuser_settings行を確実に作ってからマーカーを見る。
  await localSqliteRepository.settings.getSettings();
  if (!(await localSqliteRepository.settings.hasSeededPresets())) {
    await localSqliteRepository.tags.seedSystemTags();
    await localSqliteRepository.genres.seedSystemGenres();
    await localSqliteRepository.settings.markPresetsSeeded();
  }
  const { searchKeyVersion } = await localSqliteRepository.settings.getPreferences();
  if (searchKeyVersion !== SEARCH_KEY_VERSION) {
    await rebuildSearchKeys(db, ownerId);
    await localSqliteRepository.settings.setPreference("searchKeyVersion", SEARCH_KEY_VERSION);
  }
}
