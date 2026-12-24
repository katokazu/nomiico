import { migrate } from "drizzle-orm/expo-sqlite/migrator";

import { SEARCH_KEY_VERSION } from "@/domain/searchText";
import { markDatabaseReady } from "@/services/startup";

import { db, openDatabase } from "./client";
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

/** どの段階で止まったか。復旧画面と診断で、個人情報を含まない手がかりとして見せる。 */
export type BootstrapStep = "open" | "migrate" | "owner" | "prepare";

export class BootstrapError extends Error {
  constructor(
    readonly step: BootstrapStep,
    readonly original: unknown,
  ) {
    super(`bootstrap failed: ${step}`);
    this.name = "BootstrapError";
  }
}

async function step<T>(name: BootstrapStep, run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new BootstrapError(name, error);
  }
}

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
  await step("open", openDatabase);
  // 全部の更新が1つのトランザクションで、失敗すると更新前のまま残る。ここで止まる限り、
  // 以降の書き込み・整理・通知の予約は始まらない(SAFE05)。
  const before = appliedMigrations();
  await step("migrate", () => migrate(db, migrations));
  const ownerId = await step("owner", getOwnerId);
  await step("prepare", () => prepareData(ownerId));
  markDatabaseReady(before !== appliedMigrations());
}

/** 適用済みの更新の数。初回の起動と通常の起動の時間を分けて見るために使う。 */
function appliedMigrations(): number {
  try {
    return (
      openDatabase().getFirstSync<{ n: number }>("SELECT count(*) AS n FROM __drizzle_migrations")
        ?.n ?? 0
    );
  } catch {
    return 0; // まだ表が無い
  }
}

async function prepareData(ownerId: string): Promise<void> {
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
