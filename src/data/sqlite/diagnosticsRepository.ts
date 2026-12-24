import { and, count, eq, isNotNull, sql } from "drizzle-orm";

import type { DiagnosticsRepository } from "@/data/repository";
import type { DataCounts } from "@/domain/models";

import type { db as Database } from "./client";
import { liveRestaurant, liveVisit } from "./conditions";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { drafts, restaurants, visits } from "./schema";

/** アプリ内診断のための読み取り (docs/specs/follow-up/data-protection.md SAFE06)。件数と版だけを返す。 */
export class SqliteDiagnosticsRepository implements DiagnosticsRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async schemaVersion(): Promise<number> {
    const [row] = await this.db.all<{ value: number }>(
      sql`SELECT count(*) AS value FROM __drizzle_migrations`,
    );
    return row?.value ?? 0;
  }

  async isHealthy(): Promise<boolean> {
    const rows = await this.db.all<Record<string, unknown>>(sql`PRAGMA quick_check(1)`);
    const orphans = await this.db.all(sql`PRAGMA foreign_key_check`);
    return Object.values(rows[0] ?? {})[0] === "ok" && orphans.length === 0;
  }

  async counts(): Promise<DataCounts> {
    const ownerId = await this.ownerId();
    const value = async (rows: Promise<{ value: number }[]>) => (await rows)[0].value;
    const select = () => this.db.select({ value: count() });
    return {
      restaurants: await value(select().from(restaurants).where(liveRestaurant(ownerId))),
      visits: await value(select().from(visits).where(liveVisit(ownerId))),
      drafts: await value(select().from(drafts).where(eq(drafts.ownerId, ownerId))),
      trash:
        (await value(
          select()
            .from(restaurants)
            .where(and(eq(restaurants.ownerId, ownerId), isNotNull(restaurants.deletedAt))),
        )) +
        (await value(
          select()
            .from(visits)
            .where(and(eq(visits.ownerId, ownerId), isNotNull(visits.deletedAt))),
        )),
    };
  }
}
