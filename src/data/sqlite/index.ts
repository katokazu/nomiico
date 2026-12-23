import { db } from "./client";
import { createLocalSqliteRepository } from "./localRepository";

/** 画面/サービス層はこれ経由でのみ永続化に触れる (docs/architecture/overview.md #Layers)。 */
export const localSqliteRepository = createLocalSqliteRepository(db);

export type { LocalSqliteRepository } from "./localRepository";
