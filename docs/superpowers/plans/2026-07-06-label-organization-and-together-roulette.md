# ラベル整理機能 と みんなで同点ルーレット演出 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ジャンル・エリア・タグをマスタ＋多対多に統一し、設定から整理（追加・改名・アイコン/色・削除）できるようにする。あわせて「みんなで決める」の同点ルーレットにスワイプと同じ抽選演出を付ける。

**Architecture:** 既存のタグ（`tags` + `restaurant_tags`）を手本に、ジャンルへ `restaurant_genres`、エリアへ `areas` + `restaurant_areas` を追加。旧 `restaurants.genre` / `restaurants.area` はマイグレーションでマスタへバックフィルし列を削除。プリセット再シードは初回一度きりに変更し、削除が復活しないようにする。UI は汎用 `LabelManager` を3リポジトリで駆動する `/organize` に集約。ルーレット演出は `swipe.tsx` 内の `RouletteSpinner` を共有コンポーネント化して両モードで使う。

**Tech Stack:** Expo / React Native、expo-router、Drizzle ORM（expo-sqlite / テストは better-sqlite3）、TanStack Query、reanimated。

## Global Constraints

- ドキュメント・コメントは日本語。コード識別子・API 名は英語。文字コード UTF-8 / 改行 LF。
- 日時は UTC ISO8601 文字列。ID は UUID v4（`newId()` = `expo-crypto.randomUUID()`）。真偽値は INTEGER(0/1)。
- 全ユーザーデータ行に `owner_id`。Repository は `owner_id` スコープ内で動作。
- 新規マイグレーションは `.sql` 追加に加えて `src/data/sqlite/migrations/migrations.js`（import と一覧）と `meta/_journal.json`（entry 追記）を手で更新する。`meta/NNNN_snapshot.json` は runtime/テストには不要なので本計画では作らない。
- テストは `npm test`（jest）。型は `npm run typecheck`（`tsc --noEmit`）。UI 変更に単体テストは無いので typecheck と実行確認でゲートする。
- 既存パターンに従う: 単一選択の複製作成 UI は `TagSelector`（複数選択）/`GenreSelector`（単一選択）、共通トークンは `src/ui/theme.ts`、アイコン/色プリセットは `src/ui/tagIcons.ts`。

## ファイル構成マップ

**新規作成**
- `src/data/sqlite/migrations/0010_presets_seed_marker.sql` — `user_settings.presets_seeded_at` 追加
- `src/data/sqlite/migrations/0011_labels_m2m.sql` — areas / restaurant_genres / restaurant_areas 作成・バックフィル・旧列 DROP
- `src/data/sqlite/areaRepository.ts` / `areaRepository.test.ts` — エリアマスタ Repository
- `src/ui/RouletteSpinner.tsx` — スワイプ/みんなで共通の抽選演出
- `src/ui/LabelManager.tsx` — 整理用の汎用一覧エディタ
- `src/app/organize.tsx` — 整理画面（ジャンル/エリア/タグ タブ）

**変更**
- `src/data/sqlite/schema.ts` — 新テーブル・`presets_seeded_at`・genre/area 列と関連 index 削除
- `src/domain/models.ts` — `Area` 追加、`Restaurant.genres/areas`、`CandidateFilter`/`RestaurantSearchCriteria` の `genreIds/areaIds`、`CandidateFilterOptions` 削除
- `src/data/repository.ts` — Genre/Area/Tag/Settings/Restaurant インターフェース更新
- `src/data/sqlite/mappers.ts` — `toGenre`/`toArea`、genres/areas ローダ、`toRestaurant` 拡張
- `src/data/sqlite/genreRepository.ts` / `genreRepository.test.ts` — M2M 化・update/delete/counts/setRestaurantGenres
- `src/data/sqlite/tagRepository.ts` / `tagRepository.test.ts` — update/delete/counts
- `src/data/sqlite/restaurantRepository.ts` / `restaurantRepository.test.ts` — genreIds/areaIds フィルタ・`listCandidateFilterOptions` 削除
- `src/data/sqlite/settingsRepository.ts` / `settingsRepository.test.ts` — `hasSeededPresets`/`markPresetsSeeded`
- `src/data/sqlite/bootstrap.ts` — 初回一度きりシード
- `src/data/sqlite/index.ts` — `areas` リポジトリ登録
- `src/domain/candidateFilterCriteria.ts` — genreIds/areaIds 正準化・describe 署名変更
- `src/domain/searchCriteria.ts` / `searchCriteria.test.ts` — genreIds/areaIds
- `src/ui/CandidateFilterForm.tsx` / `src/ui/SearchCriteriaDialog.tsx` — ジャンル/エリアを複数選択（マスタ由来）へ
- `src/app/restaurant-form.tsx` — ジャンル/エリアを複数選択に、整理への注意書き追加
- `src/services/saveService.ts` / `saveService.test.ts` — genre/area 文字列の受け渡し撤去
- 表示側 meta の swap: `src/ui/RestaurantListRow.tsx`、`src/app/(tabs)/index.tsx`、`src/app/(tabs)/records.tsx`、`src/app/(tabs)/history.tsx`、`src/app/(tabs)/search.tsx`、`src/app/visit-form.tsx`、`src/app/restaurant-preview.tsx`、`src/app/restaurant/[id].tsx`、`src/app/decide/gacha.tsx`、`src/app/decide/swipe.tsx`、`src/app/decide/together.tsx`、`src/app/decide/result.tsx`
- `src/app/settings.tsx` — 整理画面への導線
- `src/app/decide/together.tsx` — 同点ルーレット演出
- ドキュメント: `docs/database/schema.md`、`AGENTS.md`

---

## フェーズ1: プリセット再シードの一度きり化

### Task 1: `presets_seeded_at` マイグレーションとスキーマ

**Files:**
- Create: `src/data/sqlite/migrations/0010_presets_seed_marker.sql`
- Modify: `src/data/sqlite/migrations/migrations.js`
- Modify: `src/data/sqlite/migrations/meta/_journal.json`
- Modify: `src/data/sqlite/schema.ts:27-37`（userSettings）

**Interfaces:**
- Produces: `user_settings.presets_seeded_at`（TEXT NULL）、`schema.userSettings.presetsSeededAt`

- [ ] **Step 1: マイグレーション SQL を作成**

`src/data/sqlite/migrations/0010_presets_seed_marker.sql`:
```sql
ALTER TABLE `user_settings` ADD COLUMN `presets_seeded_at` text;
```

- [ ] **Step 2: migrations.js に登録**

`src/data/sqlite/migrations/migrations.js` の import 群の末尾に追加:
```js
import m0010 from './0010_presets_seed_marker.sql';
```
`migrations:` オブジェクトの `m0009` の後に `,\nm0010` を追加。

- [ ] **Step 3: _journal.json に entry 追記**

`src/data/sqlite/migrations/meta/_journal.json` の `entries` 配列末尾（idx 9 の後）に追加:
```json
    ,{
      "idx": 10,
      "version": "6",
      "when": 1783400000000,
      "tag": "0010_presets_seed_marker",
      "breakpoints": true
    }
```

- [ ] **Step 4: schema.ts の userSettings に列追加**

`src/data/sqlite/schema.ts` の `userSettings` 定義、`updatedAt` 行の直前に追加:
```ts
  presetsSeededAt: text("presets_seeded_at"),
```

- [ ] **Step 5: テストで新カラムが replay できることを確認**

Run: `npm test -- settingsRepository`
Expected: 既存の settingsRepository テストが PASS（testDb が 0010 を replay してもエラーにならない）。

- [ ] **Step 6: Commit**

```bash
git add src/data/sqlite/migrations/0010_presets_seed_marker.sql src/data/sqlite/migrations/migrations.js src/data/sqlite/migrations/meta/_journal.json src/data/sqlite/schema.ts
git commit -m "feat: user_settingsにpresets_seeded_atを追加"
```

### Task 2: シードマーカーの読み書きと一度きりシード

**Files:**
- Modify: `src/data/repository.ts:113-118`（SettingsRepository）
- Modify: `src/data/sqlite/settingsRepository.ts`
- Modify: `src/data/sqlite/settingsRepository.test.ts`
- Modify: `src/data/sqlite/bootstrap.ts`

**Interfaces:**
- Consumes: `schema.userSettings.presetsSeededAt`
- Produces: `SettingsRepository.hasSeededPresets(): Promise<boolean>`、`markPresetsSeeded(): Promise<void>`

- [ ] **Step 1: 失敗するテストを書く**

`src/data/sqlite/settingsRepository.test.ts` に追加（既存 import の `SqliteSettingsRepository` / `createTestDb` / `seedTestOwner` / `TEST_OWNER_ID` を利用。無ければ genreRepository.test.ts と同じ形で用意）:
```ts
it("tracks preset seeding as a one-time marker", async () => {
  const db = createTestDb();
  await seedTestOwner(db);
  const settings = new SqliteSettingsRepository(db, async () => TEST_OWNER_ID);
  await settings.getSettings(); // 既定行を作る
  expect(await settings.hasSeededPresets()).toBe(false);
  await settings.markPresetsSeeded();
  expect(await settings.hasSeededPresets()).toBe(true);
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- settingsRepository`
Expected: FAIL（`hasSeededPresets is not a function`）

- [ ] **Step 3: SettingsRepository インターフェースにメソッド追加**

`src/data/repository.ts` の `SettingsRepository` に追加:
```ts
  /** プリセット(システムタグ/ジャンル)を既にシード済みか。初回起動判定に使う。 */
  hasSeededPresets(): Promise<boolean>;
  /** プリセットのシード完了を記録する(以降は再シードしない)。 */
  markPresetsSeeded(): Promise<void>;
```

- [ ] **Step 4: 実装を追加**

`src/data/sqlite/settingsRepository.ts` の class 内に追加（`userSettings` / `eq` / `nowIso` を import 済みのはず。無ければ追加）:
```ts
  async hasSeededPresets(): Promise<boolean> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .select({ at: userSettings.presetsSeededAt })
      .from(userSettings)
      .where(eq(userSettings.ownerId, ownerId));
    return !!row?.at;
  }

  async markPresetsSeeded(): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db
      .update(userSettings)
      .set({ presetsSeededAt: nowIso() })
      .where(eq(userSettings.ownerId, ownerId));
  }
```

- [ ] **Step 5: bootstrap を一度きりに変更**

`src/data/sqlite/bootstrap.ts` の本体を差し替え:
```ts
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
```

- [ ] **Step 6: テストが通ることを確認**

Run: `npm test -- settingsRepository`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/data/repository.ts src/data/sqlite/settingsRepository.ts src/data/sqlite/settingsRepository.test.ts src/data/sqlite/bootstrap.ts
git commit -m "feat: プリセットのシードを初回一度きりにする"
```

---

## フェーズ2: ジャンル・エリアの M2M 化（データ層）

### Task 3: M2M マイグレーション（テーブル作成・バックフィル・旧列削除）

**Files:**
- Create: `src/data/sqlite/migrations/0011_labels_m2m.sql`
- Modify: `src/data/sqlite/migrations/migrations.js`
- Modify: `src/data/sqlite/migrations/meta/_journal.json`

**Interfaces:**
- Produces: テーブル `areas` / `restaurant_genres` / `restaurant_areas`。`restaurants.genre` / `restaurants.area` は消滅。

- [ ] **Step 1: マイグレーション SQL を作成**

`src/data/sqlite/migrations/0011_labels_m2m.sql`:
```sql
CREATE TABLE `areas` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`icon` text,
	`color` text,
	`is_system` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `app_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_areas_owner_name` ON `areas` (`owner_id`,`name`);--> statement-breakpoint
CREATE TABLE `restaurant_genres` (
	`restaurant_id` text NOT NULL,
	`genre_id` text NOT NULL,
	PRIMARY KEY(`restaurant_id`, `genre_id`),
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`genre_id`) REFERENCES `genres`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_restaurant_genres_genre` ON `restaurant_genres` (`genre_id`);--> statement-breakpoint
CREATE TABLE `restaurant_areas` (
	`restaurant_id` text NOT NULL,
	`area_id` text NOT NULL,
	PRIMARY KEY(`restaurant_id`, `area_id`),
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_restaurant_areas_area` ON `restaurant_areas` (`area_id`);--> statement-breakpoint
INSERT INTO `genres` (`id`, `owner_id`, `name`, `is_system`, `created_at`)
SELECT lower(hex(randomblob(16))), `owner_id`, `genre`, 0, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM `restaurants`
WHERE `genre` IS NOT NULL AND `genre` <> ''
  AND NOT EXISTS (
    SELECT 1 FROM `genres` g WHERE g.`owner_id` = `restaurants`.`owner_id` AND g.`name` = `restaurants`.`genre`
  )
GROUP BY `owner_id`, `genre`;--> statement-breakpoint
INSERT INTO `restaurant_genres` (`restaurant_id`, `genre_id`)
SELECT r.`id`, g.`id`
FROM `restaurants` r
JOIN `genres` g ON g.`owner_id` = r.`owner_id` AND g.`name` = r.`genre`
WHERE r.`genre` IS NOT NULL AND r.`genre` <> '';--> statement-breakpoint
INSERT INTO `areas` (`id`, `owner_id`, `name`, `is_system`, `created_at`)
SELECT lower(hex(randomblob(16))), `owner_id`, `area`, 0, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM `restaurants`
WHERE `area` IS NOT NULL AND `area` <> ''
GROUP BY `owner_id`, `area`;--> statement-breakpoint
INSERT INTO `restaurant_areas` (`restaurant_id`, `area_id`)
SELECT r.`id`, a.`id`
FROM `restaurants` r
JOIN `areas` a ON a.`owner_id` = r.`owner_id` AND a.`name` = r.`area`
WHERE r.`area` IS NOT NULL AND r.`area` <> '';--> statement-breakpoint
DROP INDEX `idx_restaurants_owner_archived_area`;--> statement-breakpoint
DROP INDEX `idx_restaurants_owner_archived_genre`;--> statement-breakpoint
ALTER TABLE `restaurants` DROP COLUMN `genre`;--> statement-breakpoint
ALTER TABLE `restaurants` DROP COLUMN `area`;
```

> 注: `genre` の distinct 追加は「マスタ未登録の旧自由文字列」を救済するため `NOT EXISTS` で既存マスタを避ける。`area` はマスタが無いので全 distinct を投入。列は index を先に消さないと DROP COLUMN が失敗する。

- [ ] **Step 2: migrations.js と _journal.json を更新**

`migrations.js` に `import m0011 from './0011_labels_m2m.sql';` を追加し、一覧に `,\nm0011`。
`_journal.json` の entries 末尾に:
```json
    ,{
      "idx": 11,
      "version": "6",
      "when": 1783400100000,
      "tag": "0011_labels_m2m",
      "breakpoints": true
    }
```

- [ ] **Step 3: replay できることを一時テストで確認**

Run: `npm test -- restaurantRepository`
Expected: この時点では schema.ts 未更新のため FAIL や型エラーが出る可能性あり。**Step 4 まで進めてから確認する**（このステップは省略可、次タスクとまとめてゲート）。

- [ ] **Step 4: Commit**

```bash
git add src/data/sqlite/migrations/0011_labels_m2m.sql src/data/sqlite/migrations/migrations.js src/data/sqlite/migrations/meta/_journal.json
git commit -m "feat: ジャンル/エリアの多対多テーブルとバックフィルを追加"
```

### Task 4: スキーマ・ドメイン型の更新

**Files:**
- Modify: `src/data/sqlite/schema.ts`
- Modify: `src/domain/models.ts`

**Interfaces:**
- Produces: `schema.areas` / `schema.restaurantGenres` / `schema.restaurantAreas`。`Area` 型、`Restaurant.genres: Genre[]` / `Restaurant.areas: Area[]`、`CandidateFilter.genreIds?/areaIds?`、`RestaurantSearchCriteria.genreIds?/areaIds?`。`CandidateFilterOptions` 削除。

- [ ] **Step 1: schema.ts に新テーブルを追加**

`src/data/sqlite/schema.ts`、`genres` テーブル定義の直後に追加:
```ts
export const areas = sqliteTable(
  "areas",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    name: text("name").notNull(),
    icon: text("icon"),
    color: text("color"),
    isSystem: integer("is_system").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_areas_owner_name").on(table.ownerId, table.name)],
);

export const restaurantGenres = sqliteTable(
  "restaurant_genres",
  {
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    genreId: text("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.restaurantId, table.genreId] }),
    index("idx_restaurant_genres_genre").on(table.genreId),
  ],
);

export const restaurantAreas = sqliteTable(
  "restaurant_areas",
  {
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    areaId: text("area_id")
      .notNull()
      .references(() => areas.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.restaurantId, table.areaId] }),
    index("idx_restaurant_areas_area").on(table.areaId),
  ],
);
```

- [ ] **Step 2: restaurants から genre/area 列と関連 index を削除**

`src/data/sqlite/schema.ts` の `restaurants` 定義から次を削除:
- 列: `genre: text("genre"),` と `area: text("area"),`
- index: `idx_restaurants_owner_archived_area` と `idx_restaurants_owner_archived_genre` の2ブロック

- [ ] **Step 3: models.ts に Area と関係配列を追加**

`src/domain/models.ts`、`Genre` 定義の直後に:
```ts
/** エリアマスタ。タグ/ジャンルと同じくマスタ+多対多で店舗に紐づく。 */
export interface Area {
  id: string;
  name: string;
  icon?: string; // Ioniconsのアイコン名(タグと同じプリセット)
  color?: string; // 表示色(HEX)
  isSystem: boolean;
}
```
`Restaurant` の `genre?: string;` と `area?: string;` を削除し、`tags: Tag[];` の直前に:
```ts
  genres: Genre[];
  areas: Area[];
```

- [ ] **Step 4: フィルタ/検索条件を *Ids へ**

`CandidateFilter` の `area?: string;` `genre?: string;` を削除し先頭に:
```ts
  areaIds?: string[];
  genreIds?: string[];
```
`RestaurantSearchCriteria` の `area?: string;` `genre?: string;` を削除し `nameQuery?` の後に:
```ts
  areaIds?: string[];
  genreIds?: string[];
```
`CandidateFilterOptions` インターフェース（`areas: string[]; genres: string[];`）を丸ごと削除。

- [ ] **Step 5: typecheck で波及箇所を洗い出す**

Run: `npm run typecheck`
Expected: FAIL。mappers/repository/UI が旧 `genre`/`area` を参照しているエラーが多数出る。これらは後続タスクで解消する。**このタスクのゲートは「schema と models の記述が意図どおり」までとし、typecheck 全体 PASS は Task 10 で確認する。**

- [ ] **Step 6: Commit**

```bash
git add src/data/sqlite/schema.ts src/domain/models.ts
git commit -m "feat: areas/restaurant_genres/restaurant_areasのスキーマと型を追加"
```

### Task 5: マッパー（toGenre/toArea・ローダ・toRestaurant 拡張）

**Files:**
- Modify: `src/data/sqlite/mappers.ts`
- Modify: `src/data/sqlite/restaurantRepository.ts:66`（create の toRestaurant 呼び出し）
- Modify: `src/data/sqlite/viewHistoryRepository.ts:77`（toRestaurant 呼び出し）

**Interfaces:**
- Consumes: `schema.genres` / `schema.areas` / `schema.restaurantGenres` / `schema.restaurantAreas`
- Produces: `toGenre(row): Genre`、`toArea(row): Area`、`loadGenresByRestaurantId(db, ids)`、`loadAreasByRestaurantId(db, ids)`、`toRestaurant(row, tags, genres, areas)`（後2引数は既定 `[]`）。`toRestaurantsWithTags`/`toRestaurantWithTags` は内部で3リレーションをロード。

- [ ] **Step 1: import と型を追加**

`src/data/sqlite/mappers.ts` の import に `genres`, `areas`, `restaurantGenres`, `restaurantAreas` を追加、ドメイン型 import に `Area`, `Genre` を追加。型エイリアス群に:
```ts
type GenreRow = typeof genres.$inferSelect;
type AreaRow = typeof areas.$inferSelect;
```

- [ ] **Step 2: toGenre / toArea を追加**

`toTag` の直後に:
```ts
export function toGenre(row: GenreRow): Genre {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    isSystem: row.isSystem === 1,
  };
}

export function toArea(row: AreaRow): Area {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    isSystem: row.isSystem === 1,
  };
}
```

- [ ] **Step 3: toRestaurant を拡張**

`toRestaurant` の署名と本体を変更:
```ts
export function toRestaurant(
  row: RestaurantRow,
  restaurantTagsList: Tag[],
  restaurantGenresList: Genre[] = [],
  restaurantAreasList: Area[] = [],
): Restaurant {
```
本体の `genre: row.genre ?? undefined,` と `area: row.area ?? undefined,` を削除し、`tags: restaurantTagsList,` の直前に:
```ts
    genres: restaurantGenresList,
    areas: restaurantAreasList,
```

- [ ] **Step 4: genres/areas ローダを追加**

`loadTagsByRestaurantId` を手本に追加:
```ts
export async function loadGenresByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, Genre[]>> {
  const grouped = new Map<string, Genre[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select({ restaurantId: restaurantGenres.restaurantId, genre: genres })
    .from(restaurantGenres)
    .innerJoin(genres, eq(restaurantGenres.genreId, genres.id))
    .where(inArray(restaurantGenres.restaurantId, restaurantIds));
  for (const row of rows) {
    const list = grouped.get(row.restaurantId) ?? [];
    list.push(toGenre(row.genre));
    grouped.set(row.restaurantId, list);
  }
  return grouped;
}

export async function loadAreasByRestaurantId(
  db: typeof Database,
  restaurantIds: string[],
): Promise<Map<string, Area[]>> {
  const grouped = new Map<string, Area[]>();
  if (restaurantIds.length === 0) return grouped;
  const rows = await db
    .select({ restaurantId: restaurantAreas.restaurantId, area: areas })
    .from(restaurantAreas)
    .innerJoin(areas, eq(restaurantAreas.areaId, areas.id))
    .where(inArray(restaurantAreas.restaurantId, restaurantIds));
  for (const row of rows) {
    const list = grouped.get(row.restaurantId) ?? [];
    list.push(toArea(row.area));
    grouped.set(row.restaurantId, list);
  }
  return grouped;
}
```

- [ ] **Step 5: toRestaurantsWithTags / toRestaurantWithTags を3リレーション対応に**

`toRestaurantsWithTags` を差し替え:
```ts
export async function toRestaurantsWithTags(
  db: typeof Database,
  rows: RestaurantRow[],
): Promise<Restaurant[]> {
  const ids = rows.map((row) => row.id);
  const [tagsByRestaurant, genresByRestaurant, areasByRestaurant] = await Promise.all([
    loadTagsByRestaurantId(db, ids),
    loadGenresByRestaurantId(db, ids),
    loadAreasByRestaurantId(db, ids),
  ]);
  return rows.map((row) =>
    toRestaurant(
      row,
      tagsByRestaurant.get(row.id) ?? [],
      genresByRestaurant.get(row.id) ?? [],
      areasByRestaurant.get(row.id) ?? [],
    ),
  );
}
```
`toRestaurantWithTags` を差し替え:
```ts
export async function toRestaurantWithTags(
  db: typeof Database,
  row: RestaurantRow,
): Promise<Restaurant> {
  const [tags, genresMap, areasMap] = await Promise.all([
    loadTagsByRestaurantId(db, [row.id]),
    loadGenresByRestaurantId(db, [row.id]),
    loadAreasByRestaurantId(db, [row.id]),
  ]);
  return toRestaurant(
    row,
    tags.get(row.id) ?? [],
    genresMap.get(row.id) ?? [],
    areasMap.get(row.id) ?? [],
  );
}
```

- [ ] **Step 6: toRestaurant の直接呼び出し2箇所は変更不要を確認**

`restaurantRepository.ts:66` の `toRestaurant(row, [])` と `viewHistoryRepository.ts:77` の `toRestaurant(row.restaurants, [])` は、新引数が既定 `[]` のため**そのままで OK**（新規作成/フォールバックは genres/areas 空）。変更しない。

- [ ] **Step 7: Commit**

```bash
git add src/data/sqlite/mappers.ts
git commit -m "feat: mapperにgenres/areasのロードとtoRestaurant拡張を追加"
```

### Task 6: GenreRepository を M2M・整理対応に

**Files:**
- Modify: `src/data/repository.ts:84-89`（GenreRepository）
- Modify: `src/data/sqlite/genreRepository.ts`
- Modify: `src/data/sqlite/genreRepository.test.ts`

**Interfaces:**
- Consumes: `schema.genres` / `schema.restaurantGenres`、`mappers.toGenre`
- Produces:
  - `listGenres(): Promise<Genre[]>`
  - `listGenresWithCounts(): Promise<(Genre & { restaurantCount: number })[]>`
  - `createGenre(name, icon?, color?): Promise<Genre>`
  - `updateGenre(id, patch: { name?: string; icon?: string; color?: string }): Promise<Genre>`
  - `deleteGenre(id): Promise<void>`
  - `setRestaurantGenres(restaurantId, genreIds: string[]): Promise<void>`
  - `seedSystemGenres(): Promise<void>`

- [ ] **Step 1: 失敗するテストを書く**

`src/data/sqlite/genreRepository.test.ts` に追加。まず helper を店舗込みに拡張するため、ファイル先頭付近に import を足す:
```ts
import { restaurants, restaurantGenres } from "./schema";
```
テストを追加:
```ts
it("updates, counts and deletes with M2M links", async () => {
  const db: typeof Database = createTestDb();
  await seedTestOwner(db);
  const genres = new SqliteGenreRepository(db, async () => TEST_OWNER_ID);
  const yakiniku = await genres.createGenre("焼肉", "flame", "#EF4444");

  const now = new Date().toISOString();
  await db.insert(restaurants).values({
    id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
    sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
  });
  await genres.setRestaurantGenres("r1", [yakiniku.id]);

  const withCounts = await genres.listGenresWithCounts();
  expect(withCounts.find((g) => g.id === yakiniku.id)?.restaurantCount).toBe(1);

  const renamed = await genres.updateGenre(yakiniku.id, { name: "焼き肉" });
  expect(renamed.name).toBe("焼き肉");

  await genres.deleteGenre(yakiniku.id);
  expect(await genres.listGenres()).toHaveLength(0);
  const links = await db.select().from(restaurantGenres);
  expect(links).toHaveLength(0); // CASCADE
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- genreRepository`
Expected: FAIL（`listGenresWithCounts is not a function` 等）

- [ ] **Step 3: インターフェースを更新**

`src/data/repository.ts` の `GenreRepository` を差し替え:
```ts
/** ジャンルマスタ。restaurants.genreの名前に対する見た目(アイコン/色)と選択肢を提供する。 */
export interface GenreRepository {
  listGenres(): Promise<Genre[]>;
  listGenresWithCounts(): Promise<(Genre & { restaurantCount: number })[]>;
  createGenre(name: string, icon?: string, color?: string): Promise<Genre>;
  updateGenre(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Genre>;
  /** マスタ削除。restaurant_genresはCASCADEで外れる。 */
  deleteGenre(id: string): Promise<void>;
  setRestaurantGenres(restaurantId: string, genreIds: string[]): Promise<void>;
  seedSystemGenres(): Promise<void>;
}
```
`Genre` は既に import 済み。

- [ ] **Step 4: 実装を更新**

`src/data/sqlite/genreRepository.ts`: import を `import { and, eq, inArray, sql } from "drizzle-orm";` に、`import { genres, restaurantGenres } from "./schema";`、`import { toGenre } from "./mappers";` を追加し、ローカルの `toGenre`（末尾関数）を削除。class に以下を追加/変更:
```ts
  async listGenresWithCounts(): Promise<(Genre & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(genres).where(eq(genres.ownerId, ownerId));
    const counts = await this.db
      .select({ genreId: restaurantGenres.genreId, c: sql<number>`count(*)` })
      .from(restaurantGenres)
      .groupBy(restaurantGenres.genreId);
    const countMap = new Map(counts.map((row) => [row.genreId, Number(row.c)]));
    return rows.map((row) => ({ ...toGenre(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async updateGenre(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Genre> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof genres.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(genres)
      .set(values)
      .where(and(eq(genres.id, id), eq(genres.ownerId, ownerId)))
      .returning();
    return toGenre(row);
  }

  async deleteGenre(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(genres).where(and(eq(genres.id, id), eq(genres.ownerId, ownerId)));
  }

  async setRestaurantGenres(restaurantId: string, genreIds: string[]): Promise<void> {
    await this.db
      .delete(restaurantGenres)
      .where(eq(restaurantGenres.restaurantId, restaurantId));
    if (genreIds.length === 0) return;
    await this.db
      .insert(restaurantGenres)
      .values(genreIds.map((genreId) => ({ restaurantId, genreId })));
  }
```
`toGenre` の import 化に伴い、`listGenres`/`createGenre` の `toGenre(row)` 呼び出しはそのまま動く。

- [ ] **Step 5: テストが通ることを確認**

Run: `npm test -- genreRepository`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/data/repository.ts src/data/sqlite/genreRepository.ts src/data/sqlite/genreRepository.test.ts
git commit -m "feat: GenreRepositoryをM2M・整理(更新/削除/件数)対応に"
```

### Task 7: AreaRepository を新設

**Files:**
- Create: `src/data/sqlite/areaRepository.ts`
- Create: `src/data/sqlite/areaRepository.test.ts`
- Modify: `src/data/repository.ts`（AreaRepository 追加）
- Modify: `src/data/sqlite/index.ts`

**Interfaces:**
- Consumes: `schema.areas` / `schema.restaurantAreas`、`mappers.toArea`
- Produces: `AreaRepository { listAreas; listAreasWithCounts; createArea; updateArea; deleteArea; setRestaurantAreas }`、`localSqliteRepository.areas`

- [ ] **Step 1: 失敗するテストを書く**

`src/data/sqlite/areaRepository.test.ts`:
```ts
import { SqliteAreaRepository } from "./areaRepository";
import { restaurants, restaurantAreas } from "./schema";
import { createTestDb, seedTestOwner, TEST_OWNER_ID } from "./testDb";
import type { db as Database } from "./client";

describe("SqliteAreaRepository", () => {
  async function makeRepo() {
    const db: typeof Database = createTestDb();
    await seedTestOwner(db);
    return { db, areas: new SqliteAreaRepository(db, async () => TEST_OWNER_ID) };
  }

  it("creates, links, counts, updates and deletes areas", async () => {
    const { db, areas } = await makeRepo();
    const shibuya = await areas.createArea("渋谷", "location", "#3B82F6");
    expect(shibuya.name).toBe("渋谷");

    const now = new Date().toISOString();
    await db.insert(restaurants).values({
      id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
      sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
    });
    await areas.setRestaurantAreas("r1", [shibuya.id]);

    const withCounts = await areas.listAreasWithCounts();
    expect(withCounts.find((a) => a.id === shibuya.id)?.restaurantCount).toBe(1);

    const renamed = await areas.updateArea(shibuya.id, { name: "渋谷駅" });
    expect(renamed.name).toBe("渋谷駅");

    await areas.deleteArea(shibuya.id);
    expect(await areas.listAreas()).toHaveLength(0);
    expect(await db.select().from(restaurantAreas)).toHaveLength(0);
  });

  it("rejects duplicated area names", async () => {
    const { areas } = await makeRepo();
    await areas.createArea("新宿");
    await expect(areas.createArea("新宿")).rejects.toThrow();
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- areaRepository`
Expected: FAIL（モジュールが無い）

- [ ] **Step 3: AreaRepository インターフェースを追加**

`src/data/repository.ts` の `GenreRepository` の直後に:
```ts
/** エリアマスタ。タグ/ジャンルと同じくマスタ+多対多。 */
export interface AreaRepository {
  listAreas(): Promise<Area[]>;
  listAreasWithCounts(): Promise<(Area & { restaurantCount: number })[]>;
  createArea(name: string, icon?: string, color?: string): Promise<Area>;
  updateArea(id: string, patch: { name?: string; icon?: string; color?: string }): Promise<Area>;
  deleteArea(id: string): Promise<void>;
  setRestaurantAreas(restaurantId: string, areaIds: string[]): Promise<void>;
}
```
先頭の型 import 群に `Area,` を追加。

- [ ] **Step 4: 実装を作成**

`src/data/sqlite/areaRepository.ts`:
```ts
import { and, eq, sql } from "drizzle-orm";

import type { AreaRepository } from "@/data/repository";
import type { Area } from "@/domain/models";

import type { db as Database } from "./client";
import { toArea } from "./mappers";
import { getOwnerId, type OwnerIdProvider } from "./ownerId";
import { areas, restaurantAreas } from "./schema";
import { newId, nowIso } from "./util";

/** エリアマスタ (docs/database/schema.md `areas` / `restaurant_areas`)。 */
export class SqliteAreaRepository implements AreaRepository {
  constructor(
    private readonly db: typeof Database,
    private readonly ownerId: OwnerIdProvider = getOwnerId,
  ) {}

  async listAreas(): Promise<Area[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(areas).where(eq(areas.ownerId, ownerId));
    return rows.map(toArea);
  }

  async listAreasWithCounts(): Promise<(Area & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(areas).where(eq(areas.ownerId, ownerId));
    const counts = await this.db
      .select({ areaId: restaurantAreas.areaId, c: sql<number>`count(*)` })
      .from(restaurantAreas)
      .groupBy(restaurantAreas.areaId);
    const countMap = new Map(counts.map((row) => [row.areaId, Number(row.c)]));
    return rows.map((row) => ({ ...toArea(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async createArea(name: string, icon?: string, color?: string): Promise<Area> {
    const ownerId = await this.ownerId();
    const [row] = await this.db
      .insert(areas)
      .values({ id: newId(), ownerId, name, icon, color, createdAt: nowIso() })
      .returning();
    return toArea(row);
  }

  async updateArea(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Area> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof areas.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(areas)
      .set(values)
      .where(and(eq(areas.id, id), eq(areas.ownerId, ownerId)))
      .returning();
    return toArea(row);
  }

  async deleteArea(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(areas).where(and(eq(areas.id, id), eq(areas.ownerId, ownerId)));
  }

  async setRestaurantAreas(restaurantId: string, areaIds: string[]): Promise<void> {
    await this.db.delete(restaurantAreas).where(eq(restaurantAreas.restaurantId, restaurantId));
    if (areaIds.length === 0) return;
    await this.db
      .insert(restaurantAreas)
      .values(areaIds.map((areaId) => ({ restaurantId, areaId })));
  }
}
```

- [ ] **Step 5: index.ts に登録**

`src/data/sqlite/index.ts` に `import { SqliteAreaRepository } from "./areaRepository";` を追加、`localSqliteRepository` に `areas: new SqliteAreaRepository(db),` を追加（`genres` の隣）。

- [ ] **Step 6: テストが通ることを確認**

Run: `npm test -- areaRepository`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/data/repository.ts src/data/sqlite/areaRepository.ts src/data/sqlite/areaRepository.test.ts src/data/sqlite/index.ts
git commit -m "feat: AreaRepositoryを新設しindexに登録"
```

### Task 8: TagRepository に update/delete/counts を追加

**Files:**
- Modify: `src/data/repository.ts:91-96`（TagRepository）
- Modify: `src/data/sqlite/tagRepository.ts`
- Modify: `src/data/sqlite/tagRepository.test.ts`

**Interfaces:**
- Produces: `listTagsWithCounts()`、`updateTag(id, patch)`、`deleteTag(id)`

- [ ] **Step 1: 失敗するテストを書く**

`src/data/sqlite/tagRepository.test.ts` に追加（既存の helper を利用。`restaurants`, `restaurantTags` を schema から import 済みでなければ追加）:
```ts
it("updates, counts and deletes tags", async () => {
  const db = createTestDb();
  await seedTestOwner(db);
  const tags = new SqliteTagRepository(db, async () => TEST_OWNER_ID);
  const created = await tags.createTag("落ち着く", "custom", "cafe", "#8B5CF6");

  const now = new Date().toISOString();
  await db.insert(restaurants).values({
    id: "r1", ownerId: TEST_OWNER_ID, name: "店1", searchName: "店1",
    sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
  });
  await tags.setRestaurantTags("r1", [created.id]);

  const withCounts = await tags.listTagsWithCounts();
  expect(withCounts.find((t) => t.id === created.id)?.restaurantCount).toBe(1);

  const renamed = await tags.updateTag(created.id, { name: "しっとり" });
  expect(renamed.name).toBe("しっとり");

  await tags.deleteTag(created.id);
  expect((await tags.listTags()).find((t) => t.id === created.id)).toBeUndefined();
  expect(await db.select().from(restaurantTags)).toHaveLength(0);
});
```
（`restaurants`, `restaurantTags` の import が無ければ `import { restaurants, restaurantTags } from "./schema";` を追加）

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- tagRepository`
Expected: FAIL

- [ ] **Step 3: インターフェースを更新**

`src/data/repository.ts` の `TagRepository` に追加:
```ts
  listTagsWithCounts(): Promise<(Tag & { restaurantCount: number })[]>;
  updateTag(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Tag>;
  /** マスタ削除。restaurant_tagsはCASCADEで外れる。 */
  deleteTag(id: string): Promise<void>;
```

- [ ] **Step 4: 実装を追加**

`src/data/sqlite/tagRepository.ts` の import に `sql` を追加（`import { and, eq, ne, notInArray, sql } from "drizzle-orm";`）。class に追加:
```ts
  async listTagsWithCounts(): Promise<(Tag & { restaurantCount: number })[]> {
    const ownerId = await this.ownerId();
    const rows = await this.db.select().from(tags).where(eq(tags.ownerId, ownerId));
    const counts = await this.db
      .select({ tagId: restaurantTags.tagId, c: sql<number>`count(*)` })
      .from(restaurantTags)
      .groupBy(restaurantTags.tagId);
    const countMap = new Map(counts.map((row) => [row.tagId, Number(row.c)]));
    return rows.map((row) => ({ ...toTag(row), restaurantCount: countMap.get(row.id) ?? 0 }));
  }

  async updateTag(
    id: string,
    patch: { name?: string; icon?: string; color?: string },
  ): Promise<Tag> {
    const ownerId = await this.ownerId();
    const values: Partial<typeof tags.$inferInsert> = {};
    if (patch.name !== undefined) values.name = patch.name;
    if ("icon" in patch) values.icon = patch.icon ?? null;
    if ("color" in patch) values.color = patch.color ?? null;
    const [row] = await this.db
      .update(tags)
      .set(values)
      .where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)))
      .returning();
    return toTag(row);
  }

  async deleteTag(id: string): Promise<void> {
    const ownerId = await this.ownerId();
    await this.db.delete(tags).where(and(eq(tags.id, id), eq(tags.ownerId, ownerId)));
  }
```

- [ ] **Step 5: テストが通ることを確認**

Run: `npm test -- tagRepository`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/data/repository.ts src/data/sqlite/tagRepository.ts src/data/sqlite/tagRepository.test.ts
git commit -m "feat: TagRepositoryに更新/削除/件数を追加"
```

### Task 9: RestaurantRepository のフィルタを genreIds/areaIds へ

**Files:**
- Modify: `src/data/repository.ts`（`listCandidateFilterOptions` の宣言を削除）
- Modify: `src/data/sqlite/restaurantRepository.ts`
- Modify: `src/data/sqlite/restaurantRepository.test.ts`

**Interfaces:**
- Consumes: `schema.restaurantGenres` / `schema.restaurantAreas`
- Produces: `pickCandidates`/`countCandidates`/`search` が `genreIds`/`areaIds` を OR 一致で扱う。`listCandidateFilterOptions` と `CandidateFilterOptions` は廃止。

- [ ] **Step 1: 失敗するテストへ更新**

`src/data/sqlite/restaurantRepository.test.ts` の既存テストで `area`/`genre` を使う箇所を書き換える。まずセットアップで店舗にジャンル/エリアを M2M で付ける必要がある。テスト先頭に helper を足す:
```ts
import { restaurantGenres, restaurantAreas, genres, areas } from "./schema";

async function linkGenre(db, ownerId, restaurantId, name) {
  const [g] = await db.insert(genres)
    .values({ id: `g_${name}`, ownerId, name, createdAt: new Date().toISOString() })
    .onConflictDoNothing().returning();
  const gid = g?.id ?? `g_${name}`;
  await db.insert(restaurantGenres).values({ restaurantId, genreId: gid }).onConflictDoNothing();
  return gid;
}
async function linkArea(db, ownerId, restaurantId, name) {
  const [a] = await db.insert(areas)
    .values({ id: `a_${name}`, ownerId, name, createdAt: new Date().toISOString() })
    .onConflictDoNothing().returning();
  const aid = a?.id ?? `a_${name}`;
  await db.insert(restaurantAreas).values({ restaurantId, areaId: aid }).onConflictDoNothing();
  return aid;
}
```
既存の「渋谷/新宿」を使うテスト（`pickCandidates({ area: "渋谷" })`、`countCandidates({ area: "新宿" })`、`listCandidateFilterOptions` を expect している箇所）を次のように更新:
- 各対象店舗を作った後に `const shibuyaId = await linkArea(db, TEST_OWNER_ID, "<restaurantId>", "渋谷");` などでリンク。
- `pickCandidates({ area: "渋谷" })` → `pickCandidates({ areaIds: [shibuyaId] })`
- `countCandidates({ area: "新宿" })` → `countCandidates({ areaIds: ["a_新宿(存在しないID)"] })` は 0 を期待。存在しないエリアIDで 0 になることを確認する形にする。
- `listCandidateFilterOptions` を使うテストブロックは**削除**する（メソッド廃止のため）。

新規に OR 一致テストを追加:
```ts
it("filters candidates by any of genreIds/areaIds", async () => {
  const db = createTestDb();
  await seedTestOwner(db);
  const repo = new SqliteRestaurantRepository(db, async () => TEST_OWNER_ID);
  const now = new Date().toISOString();
  for (const id of ["r1", "r2", "r3"]) {
    await db.insert(restaurants).values({
      id, ownerId: TEST_OWNER_ID, name: id, searchName: id,
      sourceType: "manual", desireLevel: 3, createdAt: now, updatedAt: now,
    });
  }
  const sushi = await linkGenre(db, TEST_OWNER_ID, "r1", "寿司");
  const yakitori = await linkGenre(db, TEST_OWNER_ID, "r2", "焼鳥");
  await linkGenre(db, TEST_OWNER_ID, "r3", "ラーメン");

  const picked = await repo.pickCandidates({ genreIds: [sushi, yakitori] });
  expect(picked.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  expect(await repo.countCandidates({ genreIds: [sushi] })).toBe(1);
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- restaurantRepository`
Expected: FAIL（`areaIds`/`genreIds` 未対応、`listCandidateFilterOptions` 参照エラー）

- [ ] **Step 3: repository.ts の宣言を削除**

`src/data/repository.ts` の `RestaurantRepository` から `listCandidateFilterOptions(): Promise<CandidateFilterOptions>;` の行を削除。型 import から `CandidateFilterOptions` を削除。

- [ ] **Step 4: restaurantRepository.ts を更新**

import から `CandidateFilterOptions` を削除。`isNotNull` はまだ他で使っていなければ削除（`listCandidateFilterOptions` 撤去で不要になるなら外す）。`restaurantTags` に加えて `restaurantGenres, restaurantAreas` を schema import に追加。

`restaurantIdsWithAnyTag` の直後に汎用ヘルパを追加:
```ts
  private async restaurantIdsWithAnyGenre(genreIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantGenres.restaurantId })
      .from(restaurantGenres)
      .where(inArray(restaurantGenres.genreId, genreIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }

  private async restaurantIdsWithAnyArea(areaIds: string[]): Promise<string[]> {
    const rows = await this.db
      .select({ restaurantId: restaurantAreas.restaurantId })
      .from(restaurantAreas)
      .where(inArray(restaurantAreas.areaId, areaIds));
    return [...new Set(rows.map((row) => row.restaurantId))];
  }
```

`buildCandidateConditions` 内の area/genre ブロックを差し替え:
```ts
    if (filter.areaIds && filter.areaIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyArea(filter.areaIds);
      if (ids.length === 0) return null;
      conditions.push(inArray(restaurants.id, ids));
    }
    if (filter.genreIds && filter.genreIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyGenre(filter.genreIds);
      if (ids.length === 0) return null;
      conditions.push(inArray(restaurants.id, ids));
    }
```
（削除する旧行: `if (filter.area) { conditions.push(eq(restaurants.area, filter.area)); }` と `if (filter.genre) {...}`）

`search` 内の area/genre ブロックを差し替え:
```ts
    if (criteria.areaIds && criteria.areaIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyArea(criteria.areaIds);
      if (ids.length === 0) return [];
      conditions.push(inArray(restaurants.id, ids));
    }
    if (criteria.genreIds && criteria.genreIds.length > 0) {
      const ids = await this.restaurantIdsWithAnyGenre(criteria.genreIds);
      if (ids.length === 0) return [];
      conditions.push(inArray(restaurants.id, ids));
    }
```
（削除する旧行: `if (criteria.area) {...}` と `if (criteria.genre) {...}`）

`listCandidateFilterOptions` メソッド全体を削除。

- [ ] **Step 5: テストが通ることを確認**

Run: `npm test -- restaurantRepository`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/data/repository.ts src/data/sqlite/restaurantRepository.ts src/data/sqlite/restaurantRepository.test.ts
git commit -m "feat: 候補/検索フィルタをgenreIds/areaIdsのOR一致に"
```

### Task 10: 条件正準化（candidateFilter / searchCriteria）を *Ids へ

**Files:**
- Modify: `src/domain/candidateFilterCriteria.ts`
- Modify: `src/domain/searchCriteria.ts`
- Modify: `src/domain/searchCriteria.test.ts`
- Modify: `src/data/sqlite/savedSearchRepository.test.ts`（area/genre を使う箇所があれば）

**Interfaces:**
- Consumes: `CandidateFilter.genreIds/areaIds`、`RestaurantSearchCriteria.genreIds/areaIds`、`Genre`, `Area`
- Produces: `normalizeCandidateFilter`/`normalizeCriteria` が *Ids を正準化。`describeCandidateFilter(filter, { tags, genres, areas })`、`describeCriteria(criteria, { tags, genres, areas })`。

- [ ] **Step 1: 失敗するテストへ更新**

`src/domain/searchCriteria.test.ts` の `area`/`genre` を使うケースを `areaIds`/`genreIds` に置き換える。例:
```ts
it("normalizes areaIds/genreIds by dedupe+sort and drops empties", () => {
  const normalized = normalizeCriteria({ areaIds: ["b", "a", "a"], genreIds: [] });
  expect(normalized.areaIds).toEqual(["a", "b"]);
  expect(normalized.genreIds).toBeUndefined();
});
```
`describeCriteria` を使うテストがあれば新署名 `describeCriteria(criteria, { tags: [], genres: [], areas: [] })` に更新。

- [ ] **Step 2: 失敗を確認**

Run: `npm test -- searchCriteria`
Expected: FAIL

- [ ] **Step 3: candidateFilterCriteria.ts を更新**

`normalizeCandidateFilter` の `if (filter.area) ...` `if (filter.genre) ...` を削除し、先頭付近に:
```ts
  if (filter.areaIds && filter.areaIds.length > 0) {
    normalized.areaIds = [...new Set(filter.areaIds)].sort();
  }
  if (filter.genreIds && filter.genreIds.length > 0) {
    normalized.genreIds = [...new Set(filter.genreIds)].sort();
  }
```
`describeCandidateFilter` の署名を変更:
```ts
export function describeCandidateFilter(
  filter: CandidateFilter,
  lookups: { tags: Tag[]; genres: Genre[]; areas: Area[] },
): string {
```
本体で `normalized.genre` / `normalized.area` を使う2行を削除し、tagIds ブロックの前に:
```ts
  const { tags, genres, areas } = lookups;
  if (normalized.genreIds) {
    parts.push(
      ...normalized.genreIds
        .map((id) => genres.find((g) => g.id === id)?.name)
        .filter((n): n is string => !!n),
    );
  }
  if (normalized.areaIds) {
    parts.push(
      ...normalized.areaIds
        .map((id) => areas.find((a) => a.id === id)?.name)
        .filter((n): n is string => !!n),
    );
  }
```
tagIds ブロックの `tags.find(...)` は `tags` を分割代入済みなのでそのまま。import に `Genre, Area` を追加。

- [ ] **Step 4: searchCriteria.ts を更新**

`normalizeCriteria` の `if (criteria.area) ...` `if (criteria.genre) ...` を削除し:
```ts
  if (criteria.areaIds && criteria.areaIds.length > 0) {
    normalized.areaIds = [...new Set(criteria.areaIds)].sort();
  }
  if (criteria.genreIds && criteria.genreIds.length > 0) {
    normalized.genreIds = [...new Set(criteria.genreIds)].sort();
  }
```
`describeCriteria` を `describeCandidateFilter` と同様に `(criteria, { tags, genres, areas })` へ変更し、`normalized.genre`/`normalized.area` の行を id→名前解決に置き換え。import に `Genre, Area` を追加。

- [ ] **Step 5: テストが通ることを確認**

Run: `npm test -- searchCriteria savedSearchRepository`
Expected: PASS（savedSearchRepository.test.ts が area/genre 文字列を使っていれば areaIds/genreIds に更新して PASS させる）

- [ ] **Step 6: Commit**

```bash
git add src/domain/candidateFilterCriteria.ts src/domain/searchCriteria.ts src/domain/searchCriteria.test.ts src/data/sqlite/savedSearchRepository.test.ts
git commit -m "feat: 条件正準化と説明ラベルをgenreIds/areaIds対応に"
```

---

## フェーズ3: フォーム・フィルタ・検索・表示の UI 更新

### Task 11: saveService から genre/area 文字列を撤去

**Files:**
- Modify: `src/services/saveService.ts`
- Modify: `src/services/saveService.test.ts`

**Interfaces:**
- Produces: `saveManual`/`updateManual` の入力から `genre`/`area` を削除（リンクはフォームが `setRestaurantGenres`/`setRestaurantAreas` で設定）。

- [ ] **Step 1: 失敗するテストへ更新**

`src/services/saveService.test.ts` で入力に `area`/`genre` を渡している箇所を削除。`updateManual` が area/genre を patch していたアサーションがあれば削除。

- [ ] **Step 2: saveService.ts を更新**

`ManualInput`（68行付近）から `area?: string;` と `genre?: string;`（あれば）を削除。`saveManual`/`updateManual` 内で `area:` / `genre:` を組み立てている箇所（97, 122, 134 付近）を削除。`patch.area`/`patch.genre` を参照する条件も削除。

- [ ] **Step 3: テスト・typecheck**

Run: `npm test -- saveService`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/services/saveService.ts src/services/saveService.test.ts
git commit -m "refactor: saveServiceからgenre/area文字列の受け渡しを撤去"
```

### Task 12: 登録/編集フォームのジャンル・エリアを複数選択に

**Files:**
- Modify: `src/app/restaurant-form.tsx`

**Interfaces:**
- Consumes: `localSqliteRepository.genres.listGenres()`、`localSqliteRepository.areas.listAreas()`、`createGenre`、`areas.createArea`、`setRestaurantGenres`、`setRestaurantAreas`、`TagSelector`
- Produces: フォームがジャンル/エリアを `selectedGenreIds`/`selectedAreaIds` で複数選択・新規作成し保存。

- [ ] **Step 1: state を id 配列へ**

`const [genre, setGenre] = useState(...)`（103行）と `const [area, setArea] = useState(...)`（104行）を削除し:
```ts
  const [selectedGenreIds, setSelectedGenreIds] = useState(
    () => initial?.genres.map((g) => g.id) ?? [],
  );
  const [selectedAreaIds, setSelectedAreaIds] = useState(
    () => initial?.areas.map((a) => a.id) ?? [],
  );
```

- [ ] **Step 2: マスタ取得を areas 対応に**

`genreOptions`/`areaOptions`/`allRestaurants` クエリ（124-143行）を次に置換:
```ts
  const { data: genres } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areas } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
  const genreList = (genres ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "ja"));
  const areaList = (areas ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "ja"));
```

- [ ] **Step 3: 作成ミューテーションを追加/更新**

既存 `createGenreMutation`/`createGenre`（145-158行）はそのまま利用可。その下に area 版を追加:
```ts
  const createAreaMutation = useMutation({
    mutationFn: (draft: CreateTagDraft) =>
      localSqliteRepository.areas.createArea(draft.name, draft.icon, draft.color),
    onSuccess: (area) => {
      setSelectedAreaIds((current) => uniqueIds([...current, area.id]));
      queryClient.invalidateQueries({ queryKey: ["areas"] });
    },
  });
  const createArea = async (draft: CreateTagDraft) => {
    try {
      return await createAreaMutation.mutateAsync(draft);
    } catch {
      Alert.alert("エリアを追加できませんでした", "同じ名前のエリアがないか確認してください。");
      return null;
    }
  };
```
`createGenre` の成功時にも選択へ加えるよう、`createGenreMutation` の `onSuccess` を `TagSelector` と揃える:
```ts
  const createGenreMutation = useMutation({
    mutationFn: (draft: CreateGenreDraft) =>
      localSqliteRepository.genres.createGenre(draft.name, draft.icon, draft.color),
    onSuccess: (genre) => {
      setSelectedGenreIds((current) => uniqueIds([...current, genre.id]));
      queryClient.invalidateQueries({ queryKey: ["genres"] });
    },
  });
```
import の `GenreSelector`/`GenreOption`/`SearchableOptionInput` は使わなくなるので削除、`CreateTagDraft` を `TagSelector` から import。

- [ ] **Step 4: 保存 mutation でリンクを設定**

`mutation` の `mutationFn`（178-205行）で、`input` から `genre`/`area` を削除し、`setRestaurantTags` の後に追加:
```ts
      await localSqliteRepository.genres.setRestaurantGenres(saved.id, selectedGenreIds);
      await localSqliteRepository.areas.setRestaurantAreas(saved.id, selectedAreaIds);
```
`onSuccess` の invalidate に `queryClient.invalidateQueries({ queryKey: ["areas"] });` を追加。

- [ ] **Step 5: ジャンル欄をマルチセレクトに**

ジャンル欄の JSX（386-397行）の `<GenreSelector .../>` を差し替え:
```tsx
          <TagSelector
            tags={genreList}
            selectedIds={selectedGenreIds}
            onToggle={(id) =>
              setSelectedGenreIds((current) =>
                current.includes(id)
                  ? current.filter((x) => x !== id)
                  : [...current, id],
              )
            }
            onCreate={createGenre}
            creating={createGenreMutation.isPending}
          />
```
`GenreSelector` は `Genre[]` を、`TagSelector` は `Tag[]` を受け取るが、`TagSelector` が使うのは `id/name/icon/color` のみ。型を満たすため `genreList` を `tags={genreList as unknown as Tag[]}` で渡すか、`TagSelector` の `tags` 型を `Pick<Tag,"id"|"name"|"icon"|"color">[]` へ緩める。**後者を採用**: `src/ui/TagSelector.tsx` の props `tags: Tag[]` を `tags: (Pick<Tag, "id" | "name" | "icon" | "color">)[]` に変更（`TagChip` は既に name/icon/color のみ使用）。

- [ ] **Step 6: エリア欄をマルチセレクトに**

エリア欄の JSX（399-409行）の `<SearchableOptionInput .../>` を差し替え:
```tsx
          <TagSelector
            tags={areaList}
            selectedIds={selectedAreaIds}
            onToggle={(id) =>
              setSelectedAreaIds((current) =>
                current.includes(id)
                  ? current.filter((x) => x !== id)
                  : [...current, id],
              )
            }
            onCreate={createArea}
            creating={createAreaMutation.isPending}
          />
```

- [ ] **Step 7: 整理への注意書きを追加**

既存の `hint`（490-492行）の直後に:
```tsx
        <Text style={styles.hint}>
          ジャンル・エリア・タグの名前変更や削除は、設定 →「ラベルの整理」からまとめてできます。
        </Text>
```

- [ ] **Step 8: saving に createAreaMutation を含める**

`const saving = mutation.isPending || createTagMutation.isPending || createGenreMutation.isPending;`（247行）に `|| createAreaMutation.isPending` を追加。

- [ ] **Step 9: typecheck**

Run: `npm run typecheck`
Expected: restaurant-form.tsx 関連のエラーが解消（他画面は後続タスクで解消するため全体はまだ FAIL 可）。restaurant-form.tsx 単体の型エラーが無いことを目視確認。

- [ ] **Step 10: Commit**

```bash
git add src/app/restaurant-form.tsx src/ui/TagSelector.tsx
git commit -m "feat: 登録フォームのジャンル/エリアを複数選択+整理の注意書き"
```

### Task 13: 決定モード共通フィルタと詳細検索を複数選択に

**Files:**
- Modify: `src/ui/CandidateFilterForm.tsx`
- Modify: `src/ui/SearchCriteriaDialog.tsx`

**Interfaces:**
- Consumes: `genres.listGenres()`、`areas.listAreas()`、`CandidateFilter.genreIds/areaIds`、`RestaurantSearchCriteria.genreIds/areaIds`、`describeCandidateFilter`/`describeCriteria` の新署名
- Produces: エリア/ジャンルをマスタ由来の複数選択で絞る両フォーム。

- [ ] **Step 1: CandidateFilterForm の options 元をマスタに**

`filterOptions` クエリ（143-146行）を削除し、代わりに:
```ts
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areaMaster } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
```
既存の `genreMaster`/`genreVisuals`（202-209行）と `areas`/`genres`（211-212行）の宣言を削除（上の `genreMaster`/`areaMaster` に一本化）。

- [ ] **Step 2: エリア/ジャンルのセクションを複数選択に**

エリアセクション（289-302行）を差し替え:
```tsx
      {(areaMaster?.length ?? 0) > 0 && (
        <FilterSection label="エリア">
          {areaMaster!.map((area) => (
            <TagChip
              key={area.id}
              tag={area}
              selected={(filter.areaIds ?? []).includes(area.id)}
              onPress={() => {
                const current = filter.areaIds ?? [];
                const next = current.includes(area.id)
                  ? current.filter((id) => id !== area.id)
                  : [...current, area.id];
                onChangeFilter({ ...filter, areaIds: next.length > 0 ? next : undefined });
              }}
            />
          ))}
        </FilterSection>
      )}
```
ジャンルセクション（304-317行）を差し替え:
```tsx
      {(genreMaster?.length ?? 0) > 0 && (
        <FilterSection label="ジャンル">
          {genreMaster!.map((genre) => (
            <TagChip
              key={genre.id}
              tag={genre}
              selected={(filter.genreIds ?? []).includes(genre.id)}
              onPress={() => {
                const current = filter.genreIds ?? [];
                const next = current.includes(genre.id)
                  ? current.filter((id) => id !== genre.id)
                  : [...current, genre.id];
                onChangeFilter({ ...filter, genreIds: next.length > 0 ? next : undefined });
              }}
            />
          ))}
        </FilterSection>
      )}
```

- [ ] **Step 3: RELAX_RULES を *Ids に**

`RelaxKey` の `"area" | "genre"` を `"areaIds" | "genreIds"` に変更。`RELAX_RULES` の `area`/`genre` エントリを差し替え:
```ts
  areaIds: {
    label: "エリア",
    isActive: (filter) => (filter.areaIds?.length ?? 0) > 0,
    strip: ({ areaIds: _a, ...rest }) => rest,
  },
  genreIds: {
    label: "ジャンル",
    isActive: (filter) => (filter.genreIds?.length ?? 0) > 0,
    strip: ({ genreIds: _g, ...rest }) => rest,
  },
```

- [ ] **Step 4: describe 呼び出しを新署名に**

`describeCandidateFilter(item.criteria, tags ?? [])`（270, 282行）と `describeCandidateFilter(filter, tags ?? [])`（478行）を:
```ts
describeCandidateFilter(item.criteria, { tags: tags ?? [], genres: genreMaster ?? [], areas: areaMaster ?? [] })
```
の形へ更新（filter 版も同様）。

- [ ] **Step 5: SearchCriteriaDialog を複数選択に**

`allRestaurants` クエリ（51-54行）と `areas`/`genres`（70-77行）、`genreMaster`/`genreVisuals`（60-68行）を、マスタ取得へ置換:
```ts
  const { data: genreMaster } = useQuery({
    queryKey: ["genres"],
    queryFn: () => localSqliteRepository.genres.listGenres(),
  });
  const { data: areaMaster } = useQuery({
    queryKey: ["areas"],
    queryFn: () => localSqliteRepository.areas.listAreas(),
  });
```
エリアセクション（104-117行）とジャンルセクション（119-132行）を、CandidateFilterForm と同じ複数選択パターン（`draft.areaIds`/`draft.genreIds` をトグル、`TagChip` に `tag={area}`/`tag={genre}`）へ差し替え。`distinct` ヘルパが未使用になれば削除。

- [ ] **Step 6: typecheck**

Run: `npm run typecheck`
Expected: CandidateFilterForm / SearchCriteriaDialog のエラー解消。

- [ ] **Step 7: Commit**

```bash
git add src/ui/CandidateFilterForm.tsx src/ui/SearchCriteriaDialog.tsx
git commit -m "feat: 決定フィルタと詳細検索のジャンル/エリアを複数選択に"
```

### Task 14: 表示 meta の genre/area を genres/areas に置換

**Files（各 1〜2 行の meta 連結を置換）:**
- `src/ui/RestaurantListRow.tsx:31`
- `src/app/(tabs)/index.tsx:295,298,334-335`
- `src/app/(tabs)/records.tsx:264`
- `src/app/(tabs)/history.tsx:95`
- `src/app/(tabs)/search.tsx:562-575`（criteria チップ）
- `src/app/visit-form.tsx:143`
- `src/app/restaurant-preview.tsx:55-56`
- `src/app/restaurant/[id].tsx:126-127`
- `src/app/decide/gacha.tsx:262,290,365`
- `src/app/decide/swipe.tsx:295,394,496,524`
- `src/app/decide/together.tsx:413`
- `src/app/decide/result.tsx:40-41`

**Interfaces:**
- Consumes: `Restaurant.genres: Genre[]`, `Restaurant.areas: Area[]`

- [ ] **Step 1: 単純な meta 連結を置換**

各所の `restaurant.genre` を `...restaurant.genres.map((g) => g.name)`、`restaurant.area` を `...restaurant.areas.map((a) => a.name)` へ展開する。具体例:
  - `RestaurantListRow.tsx:31`:
    ```ts
    const meta = [...restaurant.genres.map((g) => g.name), ...restaurant.areas.map((a) => a.name)].filter(Boolean).join(" / ");
    ```
  - `records.tsx:264` / `history.tsx:95` も同型に置換。
  - `gacha.tsx:290` / `swipe.tsx:496,524` / `together.tsx:413` / `gacha.tsx:365` / `swipe.tsx:295` の `[restaurant.genre, restaurant.area, ...]` は先頭2要素を上記スプレッドに置換（例）:
    ```ts
    const meta = [
      ...restaurant.genres.map((g) => g.name),
      ...restaurant.areas.map((a) => a.name),
      restaurant.nearestStation,
      restaurant.priceRange,
    ].filter(Boolean).join(" / ");
    ```
  - `restaurant-preview.tsx:55-56` / `restaurant/[id].tsx:126-127` / `result.tsx:40-41` の配列内 `restaurant.genre, restaurant.area,` を同様に置換。

- [ ] **Step 2: 単一ジャンル前提の表示を配列先頭に**

  - `index.tsx:295`: `const areaText = [restaurant.area, restaurant.nearestStation]...` → `const areaText = [restaurant.areas.map((a) => a.name).join(" "), restaurant.nearestStation].filter(Boolean).join(" / ");`
  - `index.tsx:298`: `if (restaurant.genre) facts.push(["ジャンル", restaurant.genre]);` → `if (restaurant.genres.length > 0) facts.push(["ジャンル", restaurant.genres.map((g) => g.name).join(" / ")]);`
  - `index.tsx:334-335`: `{!!restaurant.genre && !restaurant.thumbnailUrl && (<Text style={styles.heroGenre}>{restaurant.genre}</Text>)}` → 条件を `restaurant.genres.length > 0 && !restaurant.thumbnailUrl`、表示を `{restaurant.genres.map((g) => g.name).join(" / ")}`。
  - `gacha.tsx:262` / `swipe.tsx:394`（ルーレット/スピナー内 `restaurant.genre`）: `{restaurant.genres.length > 0 && <Text style={styles.spinnerGenre}>{restaurant.genres[0].name}</Text>}`（swipe は `styles.rouletteGenre`）。
  - `visit-form.tsx:143`: `{!!restaurant?.area && <Text style={styles.meta}>{restaurant.area}</Text>}` → `{!!restaurant?.areas.length && <Text style={styles.meta}>{restaurant.areas.map((a) => a.name).join(" / ")}</Text>}`

- [ ] **Step 3: search.tsx の criteria チップを *Ids に**

`src/app/(tabs)/search.tsx:562-575` の area/genre チップを、`criteria.areaIds`/`criteria.genreIds` から名前解決して表示する形へ置換。マスタ参照が必要なため、当該コンポーネントで
```ts
const { data: genreMaster } = useQuery({ queryKey: ["genres"], queryFn: () => localSqliteRepository.genres.listGenres() });
const { data: areaMaster } = useQuery({ queryKey: ["areas"], queryFn: () => localSqliteRepository.areas.listAreas() });
```
を取得し、チップ生成を:
```ts
  for (const id of criteria.areaIds ?? []) {
    const name = areaMaster?.find((a) => a.id === id)?.name;
    if (name) chips.push({ key: `area:${id}`, label: name, onRemove: () => remove({ areaIds: (criteria.areaIds ?? []).filter((x) => x !== id) }) });
  }
  for (const id of criteria.genreIds ?? []) {
    const name = genreMaster?.find((g) => g.id === id)?.name;
    if (name) chips.push({ key: `genre:${id}`, label: name, onRemove: () => remove({ genreIds: (criteria.genreIds ?? []).filter((x) => x !== id) }) });
  }
```
（`remove` は既存の criteria 部分更新ヘルパ。空配列は normalize 側で落ちる。実ファイルの `remove` 実装に合わせて undefined 化が必要なら `.filter(...).length ? ... : undefined` にする。）

さらに同ファイルの `describeCriteria(item.criteria, tags ?? [])`（265, 278 行）と `describeCriteria(criteria, tags ?? [])`（385 行）を新署名へ更新:
```ts
describeCriteria(item.criteria, { tags: tags ?? [], genres: genreMaster ?? [], areas: areaMaster ?? [] })
```
（385 行は `criteria` を渡す同型）。上で追加した `genreMaster`/`areaMaster` を使う。

- [ ] **Step 4: 全体 typecheck**

Run: `npm run typecheck`
Expected: PASS（ここで全ファイルの genre/area 参照が解消しているはず）

- [ ] **Step 5: 全テスト**

Run: `npm test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: 一覧/詳細/決定各画面のジャンル・エリア表示を複数対応に"
```

---

## フェーズ4: 整理画面

### Task 15: 汎用ラベルエディタ `LabelManager`

**Files:**
- Create: `src/ui/LabelManager.tsx`

**Interfaces:**
- Consumes: `TAG_ICON_OPTIONS`/`TAG_COLOR_OPTIONS`/`DEFAULT_TAG_COLOR`/`TagIconName`（`src/ui/tagIcons.ts`）、`TagChip`、`theme`
- Produces:
  ```ts
  export interface LabelItem {
    id: string; name: string; icon?: string; color?: string; isSystem: boolean; restaurantCount: number;
  }
  export interface LabelManagerProps {
    noun: string; // "ジャンル" | "エリア" | "タグ"
    items: LabelItem[];
    busy: boolean;
    onCreate: (draft: { name: string; icon?: TagIconName; color: string }) => void;
    onUpdate: (id: string, patch: { name: string; icon?: TagIconName; color: string }) => void;
    onDelete: (item: LabelItem) => void;
  }
  export function LabelManager(props: LabelManagerProps): JSX.Element;
  ```

- [ ] **Step 1: コンポーネントを作成**

`src/ui/LabelManager.tsx`:
```tsx
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors, themedStyles } from "@/ui/theme";
import { TagChip } from "@/ui/TagChip";
import {
  DEFAULT_TAG_COLOR,
  TAG_COLOR_OPTIONS,
  TAG_ICON_OPTIONS,
  type TagIconName,
} from "@/ui/tagIcons";

export interface LabelItem {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  isSystem: boolean;
  restaurantCount: number;
}

export interface LabelManagerProps {
  noun: string;
  items: LabelItem[];
  busy: boolean;
  onCreate: (draft: { name: string; icon?: TagIconName; color: string }) => void;
  onUpdate: (id: string, patch: { name: string; icon?: TagIconName; color: string }) => void;
  onDelete: (item: LabelItem) => void;
}

/** ジャンル/エリア/タグ共通の整理エディタ。行タップで編集、上部で新規追加。 */
export function LabelManager({ noun, items, busy, onCreate, onUpdate, onDelete }: LabelManagerProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <View style={styles.container}>
      {adding ? (
        <LabelEditor
          noun={noun}
          busy={busy}
          onCancel={() => setAdding(false)}
          onSubmit={(draft) => {
            onCreate(draft);
            setAdding(false);
          }}
        />
      ) : (
        <Pressable style={styles.addRow} onPress={() => setAdding(true)}>
          <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
          <Text style={styles.addLabel}>{noun}を追加</Text>
        </Pressable>
      )}

      {items.map((item) =>
        editingId === item.id ? (
          <LabelEditor
            key={item.id}
            noun={noun}
            busy={busy}
            initial={item}
            onCancel={() => setEditingId(null)}
            onDelete={() => onDelete(item)}
            onSubmit={(draft) => {
              onUpdate(item.id, draft);
              setEditingId(null);
            }}
          />
        ) : (
          <Pressable key={item.id} style={styles.row} onPress={() => setEditingId(item.id)}>
            <TagChip tag={item} />
            <View style={styles.rowMeta}>
              <Text style={styles.count}>{item.restaurantCount}店舗</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.faint} />
            </View>
          </Pressable>
        ),
      )}
      {items.length === 0 && !adding && (
        <Text style={styles.empty}>まだ{noun}がありません。上の「追加」から作れます。</Text>
      )}
    </View>
  );
}

function LabelEditor({
  noun,
  busy,
  initial,
  onCancel,
  onSubmit,
  onDelete,
}: {
  noun: string;
  busy: boolean;
  initial?: LabelItem;
  onCancel: () => void;
  onSubmit: (draft: { name: string; icon?: TagIconName; color: string }) => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState<TagIconName | undefined>(
    (initial?.icon as TagIconName | undefined) ?? undefined,
  );
  const [color, setColor] = useState(initial?.color ?? DEFAULT_TAG_COLOR);
  const trimmed = name.trim();

  return (
    <View style={styles.editor}>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={`${noun}名`}
        placeholderTextColor={colors.faint}
        autoFocus
      />
      <Text style={styles.editorLabel}>アイコン</Text>
      <View style={styles.iconGrid}>
        <Pressable
          style={[styles.iconCell, icon === undefined && styles.iconCellOn]}
          onPress={() => setIcon(undefined)}
        >
          <Text style={styles.iconNone}>なし</Text>
        </Pressable>
        {TAG_ICON_OPTIONS.map((n) => (
          <Pressable
            key={n}
            style={[styles.iconCell, icon === n && styles.iconCellOn]}
            onPress={() => setIcon(n)}
          >
            <Ionicons name={n} size={18} color={color} />
          </Pressable>
        ))}
      </View>
      <Text style={styles.editorLabel}>カラー</Text>
      <View style={styles.colorRow}>
        {TAG_COLOR_OPTIONS.map((option) => (
          <Pressable
            key={option}
            style={[styles.colorDot, { backgroundColor: option }, color === option && styles.colorDotOn]}
            onPress={() => setColor(option)}
          />
        ))}
      </View>
      <View style={styles.editorActions}>
        <Pressable style={styles.cancelButton} onPress={onCancel}>
          <Text style={styles.cancelLabel}>やめる</Text>
        </Pressable>
        <Pressable
          style={[styles.submitButton, (busy || !trimmed) && styles.disabled]}
          disabled={busy || !trimmed}
          onPress={() => onSubmit({ name: trimmed, icon, color })}
        >
          <Text style={styles.submitLabel}>{initial ? "保存" : "追加"}</Text>
        </Pressable>
      </View>
      {onDelete && (
        <Pressable style={styles.deleteLink} onPress={onDelete} disabled={busy}>
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
          <Text style={styles.deleteLabel}>この{noun}を削除</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { gap: 10 },
    addRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
    addLabel: { fontSize: 15, fontWeight: "700", color: c.primary },
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    rowMeta: { flexDirection: "row", alignItems: "center", gap: 8 },
    count: { fontSize: 12, color: c.sub },
    empty: { fontSize: 13, color: c.faint, paddingVertical: 8 },
    editor: {
      backgroundColor: c.surfaceAlt,
      borderRadius: 12,
      padding: 12,
      gap: 8,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.ink,
      backgroundColor: c.surface,
    },
    editorLabel: { fontSize: 12, fontWeight: "700", color: c.sub },
    iconGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    iconCell: {
      width: 40,
      height: 40,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    iconCellOn: { borderColor: c.primary, borderWidth: 2 },
    iconNone: { fontSize: 10, color: c.faint },
    colorRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    colorDot: { width: 28, height: 28, borderRadius: 14 },
    colorDotOn: { borderWidth: 3, borderColor: c.ink },
    editorActions: { flexDirection: "row", gap: 8, marginTop: 4 },
    cancelButton: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      backgroundColor: c.surface,
    },
    cancelLabel: { fontSize: 13, color: c.sub, fontWeight: "600" },
    submitButton: {
      flex: 1,
      backgroundColor: c.ink,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: "center",
    },
    submitLabel: { color: c.surface, fontSize: 13, fontWeight: "700" },
    disabled: { opacity: 0.5 },
    deleteLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 6,
    },
    deleteLabel: { fontSize: 13, fontWeight: "600", color: c.danger },
  }),
);
```

- [ ] **Step 2: typecheck**

Run: `npm run typecheck`
Expected: PASS（新規ファイルの型が通る）

- [ ] **Step 3: Commit**

```bash
git add src/ui/LabelManager.tsx
git commit -m "feat: 汎用ラベルエディタLabelManagerを追加"
```

### Task 16: 整理画面 `/organize` と設定導線・削除確認

**Files:**
- Create: `src/app/organize.tsx`
- Modify: `src/app/settings.tsx`

**Interfaces:**
- Consumes: `LabelManager`、`localSqliteRepository.genres/areas/tags` の list*WithCounts/create/update/delete、`Alert`
- Produces: 設定「データ」の行 → `/organize`。3タブで各ラベルを整理。削除は使用店舗数付き確認ダイアログ。

- [ ] **Step 1: organize 画面を作成**

`src/app/organize.tsx`:
```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { localSqliteRepository } from "@/data/sqlite";
import { LabelManager, type LabelItem } from "@/ui/LabelManager";
import { themedStyles } from "@/ui/theme";
import type { TagIconName } from "@/ui/tagIcons";

type Kind = "genre" | "area" | "tag";
const TABS: { kind: Kind; label: string }[] = [
  { kind: "genre", label: "ジャンル" },
  { kind: "area", label: "エリア" },
  { kind: "tag", label: "タグ" },
];

export default function OrganizeScreen() {
  const [kind, setKind] = useState<Kind>("genre");
  return (
    <>
      <Stack.Screen options={{ title: "ラベルの整理" }} />
      <View style={styles.container}>
        <View style={styles.tabs}>
          {TABS.map((tab) => (
            <Pressable
              key={tab.kind}
              style={[styles.tab, kind === tab.kind && styles.tabOn]}
              onPress={() => setKind(tab.kind)}
            >
              <Text style={[styles.tabLabel, kind === tab.kind && styles.tabLabelOn]}>
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {kind === "genre" && <GenreManager />}
          {kind === "area" && <AreaManager />}
          {kind === "tag" && <TagManager />}
        </ScrollView>
      </View>
    </>
  );
}

function useLabelInvalidate(keys: string[]) {
  const queryClient = useQueryClient();
  return () => keys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
}

function confirmDelete(noun: string, item: LabelItem, run: () => void) {
  const body =
    item.restaurantCount > 0
      ? `この${noun}は${item.restaurantCount}店舗に付いています。削除すると、その${item.restaurantCount}店舗すべてから外れます。元に戻せません。`
      : `まだどの店舗にも付いていません。削除しますか？`;
  Alert.alert(`「${item.name}」を削除`, body, [
    { text: "キャンセル", style: "cancel" },
    { text: "削除", style: "destructive", onPress: run },
  ]);
}

function GenreManager() {
  const invalidate = useLabelInvalidate(["genres", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["genres", "withCounts"],
    queryFn: () => localSqliteRepository.genres.listGenresWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.genres.createGenre(d.name, d.icon, d.color),
    onSuccess: invalidate,
    onError: () => Alert.alert("追加できませんでした", "同じ名前がないか確認してください。"),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.genres.updateGenre(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.genres.deleteGenre(id),
    onSuccess: invalidate,
  });
  return (
    <LabelManager
      noun="ジャンル"
      items={data ?? []}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => confirmDelete("ジャンル", item, () => remove.mutate(item.id))}
    />
  );
}

function AreaManager() {
  const invalidate = useLabelInvalidate(["areas", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["areas", "withCounts"],
    queryFn: () => localSqliteRepository.areas.listAreasWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.areas.createArea(d.name, d.icon, d.color),
    onSuccess: invalidate,
    onError: () => Alert.alert("追加できませんでした", "同じ名前がないか確認してください。"),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.areas.updateArea(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.areas.deleteArea(id),
    onSuccess: invalidate,
  });
  return (
    <LabelManager
      noun="エリア"
      items={data ?? []}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => confirmDelete("エリア", item, () => remove.mutate(item.id))}
    />
  );
}

function TagManager() {
  const invalidate = useLabelInvalidate(["tags", "restaurants"]);
  const { data } = useQuery({
    queryKey: ["tags", "withCounts"],
    queryFn: () => localSqliteRepository.tags.listTagsWithCounts(),
  });
  const create = useMutation({
    mutationFn: (d: { name: string; icon?: TagIconName; color: string }) =>
      localSqliteRepository.tags.createTag(d.name, "custom", d.icon, d.color),
    onSuccess: invalidate,
    onError: () => Alert.alert("追加できませんでした", "同じ名前がないか確認してください。"),
  });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: { name: string; icon?: TagIconName; color: string } }) =>
      localSqliteRepository.tags.updateTag(v.id, v.patch),
    onSuccess: invalidate,
    onError: () => Alert.alert("保存できませんでした", "同じ名前がないか確認してください。"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => localSqliteRepository.tags.deleteTag(id),
    onSuccess: invalidate,
  });
  // シーンタグを先に、その他を後に並べる。
  const items = [...(data ?? [])].sort(
    (a, b) => Number(b.category === "situation") - Number(a.category === "situation"),
  );
  return (
    <LabelManager
      noun="タグ"
      items={items}
      busy={create.isPending || update.isPending || remove.isPending}
      onCreate={(d) => create.mutate(d)}
      onUpdate={(id, patch) => update.mutate({ id, patch })}
      onDelete={(item) => confirmDelete("タグ", item, () => remove.mutate(item.id))}
    />
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1 },
    tabs: { flexDirection: "row", gap: 8, padding: 16 },
    tab: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      alignItems: "center",
    },
    tabOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    tabLabel: { fontSize: 14, fontWeight: "700", color: c.sub },
    tabLabelOn: { color: c.primaryDark },
    body: { padding: 16, paddingTop: 0, gap: 10 },
  }),
);
```

> 注: `listTagsWithCounts` の要素は `Tag & { restaurantCount }`。`LabelItem` は同じ形（`category` は余剰プロパティとして許容）。`TagManager` の sort は `category` を参照するため、`items` の型は `(Tag & { restaurantCount: number })[]` のまま渡す。

- [ ] **Step 2: 設定に導線を追加**

`src/app/settings.tsx` の「データ」セクション、閲覧履歴の行の直後に追加:
```tsx
      <Pressable style={styles.row} onPress={() => router.push("/organize" as never)}>
        <Ionicons name="pricetags-outline" size={20} color={colors.sub} />
        <Text style={styles.rowLabel}>ラベルの整理（ジャンル・エリア・タグ）</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.faint} />
      </Pressable>
```

- [ ] **Step 3: typecheck**

Run: `npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/app/organize.tsx src/app/settings.tsx
git commit -m "feat: ラベル整理画面/organizeと設定導線を追加"
```

---

## フェーズ5: みんなで決める 同点ルーレット演出

### Task 17: `RouletteSpinner` を共有コンポーネント化

**Files:**
- Create: `src/ui/RouletteSpinner.tsx`
- Modify: `src/app/decide/swipe.tsx`

**Interfaces:**
- Produces: `export function RouletteSpinner({ candidates, onDone }: { candidates: Restaurant[]; onDone: () => void }): JSX.Element`

- [ ] **Step 1: 共有コンポーネントを作成**

`src/ui/RouletteSpinner.tsx`（`swipe.tsx` の `RouletteSpinner` と関連定数・スタイルを移設。表示は M2M 対応で `restaurant.genres[0]?.name`）:
```tsx
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import type { Restaurant } from "@/domain/models";
import { RestaurantImage } from "@/ui/RestaurantImage";
import { hofSurface, themedStyles } from "@/ui/theme";

const ROULETTE_START_DELAY_MS = 60;
const ROULETTE_DECELERATION = 1.18;
const ROULETTE_END_DELAY_MS = 360;

/**
 * 決定モード共通の抽選演出。候補カードを高速で切り替え徐々に減速してから
 * onDoneへ進める。結果自体は演出前に確定済み(スワイプ/みんなで同点で共用)。
 */
export function RouletteSpinner({
  candidates,
  onDone,
}: {
  candidates: Restaurant[];
  onDone: () => void;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let delay = ROULETTE_START_DELAY_MS;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (cancelled) return;
      delay = delay * ROULETTE_DECELERATION;
      if (delay >= ROULETTE_END_DELAY_MS) {
        onDone();
        return;
      }
      setIndex((current) => (current + 1) % candidates.length);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // 演出はマウント時に1回だけ回す(ルーレット中しか描画されない)。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const restaurant = candidates[index % candidates.length];

  return (
    <View style={styles.container}>
      <Text style={styles.title}>ルーレット中…</Text>
      <View style={[styles.card, restaurant.hallOfFame && styles.rowHof]}>
        <RestaurantImage uri={restaurant.thumbnailUrl} style={styles.image} iconSize={44} />
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>
            {restaurant.name}
          </Text>
          {restaurant.genres.length > 0 && (
            <Text style={styles.genre}>{restaurant.genres[0].name}</Text>
          )}
        </View>
      </View>
      <Text style={styles.hint}>{candidates.length}店から選んでいます</Text>
    </View>
  );
}

const styles = themedStyles((c) =>
  StyleSheet.create({
    container: { flex: 1, padding: 20, gap: 16, justifyContent: "center" },
    title: { fontSize: 22, fontWeight: "800", textAlign: "center", color: c.ink },
    card: {
      backgroundColor: c.surface,
      borderRadius: 20,
      overflow: "hidden",
      shadowColor: "#000000",
      shadowOpacity: 0.12,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 4,
    },
    image: { height: 150, width: "100%" },
    body: { padding: 18, gap: 4, alignItems: "center" },
    name: { fontSize: 22, fontWeight: "800", color: c.ink },
    genre: { fontSize: 13, color: c.sub },
    hint: { fontSize: 13, color: c.faint, textAlign: "center" },
    rowHof: { ...hofSurface(c) },
  }),
);
```

- [ ] **Step 2: swipe.tsx で共有版を使う**

`src/app/decide/swipe.tsx`:
- import に `import { RouletteSpinner } from "@/ui/RouletteSpinner";` を追加。
- ローカルの `function RouletteSpinner(...) {...}`（343-400行）と定数 `ROULETTE_START_DELAY_MS`/`ROULETTE_DECELERATION`/`ROULETTE_END_DELAY_MS`（335-337行）を削除。
- 未使用になった styles（`rouletteContainer`/`rouletteTitle`/`rouletteCard`/`rouletteImage`/`rouletteBody`/`rouletteName`/`rouletteGenre`/`rouletteHint`）を削除。
- 既に Task 14 Step 2 で `swipe.tsx:394` の genre 表示は共有版へ移っているので二重定義に注意（このタスクで local を消せば解消）。

- [ ] **Step 3: typecheck**

Run: `npm run typecheck`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/ui/RouletteSpinner.tsx src/app/decide/swipe.tsx
git commit -m "refactor: RouletteSpinnerを共有コンポーネント化"
```

### Task 18: みんなで同点ルーレットに演出を付ける

**Files:**
- Modify: `src/app/decide/together.tsx`

**Interfaces:**
- Consumes: `RouletteSpinner`、`uniformPick`

- [ ] **Step 1: state と import を追加**

`src/app/decide/together.tsx`:
- import に `import { RouletteSpinner } from "@/ui/RouletteSpinner";` を追加。
- `TogetherScreen` 本体の state 群に追加:
```ts
  const [roulettePick, setRoulettePick] = useState<Restaurant | null>(null);
  const [rouletteSpinning, setRouletteSpinning] = useState(false);
```

- [ ] **Step 2: completeMutation の onError で演出解除**

`completeMutation`（95-107行）に `onError` を追加:
```ts
    onError: () => {
      setRouletteSpinning(false);
    },
```

- [ ] **Step 3: spinning 中は演出を全面表示**

`if (stage === "result") { ... }` ブロックの直前に追加:
```tsx
  if (rouletteSpinning && roulettePick) {
    const winnerIds = tallyWinners(
      candidates.map((candidate) => ({
        restaurantId: candidate.id,
        tally: tally[candidate.id] ?? 0,
      })),
    );
    const winners = candidates.filter((candidate) => winnerIds.includes(candidate.id));
    return (
      <RouletteSpinner
        candidates={winners}
        onDone={() => completeMutation.mutate(roulettePick.id)}
      />
    );
  }
```

- [ ] **Step 4: onRoulette を演出開始に**

`ResultView` へ渡す `onRoulette`（227行）を差し替え:
```tsx
        onRoulette={() => {
          const winnerIds = tallyWinners(
            candidates.map((candidate) => ({
              restaurantId: candidate.id,
              tally: tally[candidate.id] ?? 0,
            })),
          );
          const winners = candidates.filter((candidate) => winnerIds.includes(candidate.id));
          const pick = uniformPick(winners);
          setRoulettePick(pick);
          if (winners.length > 1) {
            setRouletteSpinning(true);
          } else {
            completeMutation.mutate(pick.id);
          }
        }}
```

- [ ] **Step 5: restart で演出状態もリセット**

`restart`（109-119行）に追加:
```ts
    setRoulettePick(null);
    setRouletteSpinning(false);
```

- [ ] **Step 6: typecheck + テスト**

Run: `npm run typecheck && npm test`
Expected: PASS

- [ ] **Step 7: 手動確認（任意）**

Run: アプリを起動し「みんなで」→ わざと同点 → 「ルーレットで決める」で高速切替→減速の演出が出て結果画面へ遷移することを確認。

- [ ] **Step 8: Commit**

```bash
git add src/app/decide/together.tsx
git commit -m "feat: みんなで同点ルーレットに抽選演出を追加"
```

---

## フェーズ6: ドキュメント更新

### Task 19: schema.md と AGENTS.md を更新

**Files:**
- Modify: `docs/database/schema.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: schema.md を更新**

`restaurants` テーブルの `genre` / `area` 行を削除し、`### areas` / `### restaurant_genres` / `### restaurant_areas` の節を（`tags`/`restaurant_tags` を手本に）追記。`user_settings` に `presets_seeded_at`（初回一度きりシードのマーカー）を追記。`### genres` の説明を「名前で紐づく」から「`restaurant_genres` 多対多」へ更新。「削除規則」に「ジャンル/エリア/タグのマスタ削除は `restaurant_*` を CASCADE で外す。整理メニューからの削除は確認ダイアログ必須」を追記。

- [ ] **Step 2: AGENTS.md「現在の状況」を更新**

ジャンル/エリアの多対多化、設定の「ラベルの整理」画面、みんなで同点ルーレット演出、プリセット初回一度きりシードを反映するよう該当文を更新。

- [ ] **Step 3: Commit**

```bash
git add docs/database/schema.md AGENTS.md
git commit -m "docs: ラベルM2M・整理機能・同点ルーレットを反映"
```

---

## 完了時チェック

- [ ] `npm run typecheck` が PASS。
- [ ] `npm test` が PASS。
- [ ] 実機/シミュレータで: 登録フォームのジャンル/エリアが複数選択でき新規作成できる。設定→ラベルの整理で3種の追加/改名/色変更/削除ができ、削除時に使用店舗数付きの確認が出る。プリセット削除後に再起動しても復活しない。決定フィルタ/詳細検索でジャンル/エリアを複数で絞れる。みんなで同点でルーレット演出が出る。

---

## Self-Review メモ（作成者確認済み）

- 仕様網羅: プリセット一度きり(Task1-2) / ジャンル・エリアM2M(Task3-10) / フォーム(Task12) / フィルタ・検索(Task13) / 表示(Task14) / 整理UI+確認ダイアログ+注意書き(Task12,15,16) / 同点ルーレット(Task17-18) / ドキュメント(Task19) をカバー。
- 型整合: `listGenresWithCounts`/`listAreasWithCounts`/`listTagsWithCounts` は `T & { restaurantCount }`、`LabelItem` と互換。`setRestaurantGenres`/`setRestaurantAreas`/`setRestaurantTags`、`updateGenre`/`updateArea`/`updateTag(id, {name?,icon?,color?})`、`deleteGenre`/`deleteArea`/`deleteTag(id)` を全 Task で統一。`describeCandidateFilter`/`describeCriteria` は `(criteria, { tags, genres, areas })`。
- 既知の注意: `toRestaurant` の直接呼び出し2箇所は既定引数で無変更。`meta` snapshot(json) は runtime/テスト不要のため未生成（将来 `db:generate` 時に再生成が要る旨は Global Constraints に明記）。
