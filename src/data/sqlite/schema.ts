import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Drizzleスキーマ (docs/database/schema.md)。
 *
 * 規約:
 * - 全ユーザーデータ行にowner_id (docs/adr/0003-anonymous-auth-upgrade.md)。
 * - IDはUUID v4文字列(TEXT)。
 * - 日時はUTC ISO8601文字列(TEXT)。
 * - 真偽値はINTEGER(0/1)。
 */

export const appUser = sqliteTable("app_user", {
  id: text("id").primaryKey(),
  displayName: text("display_name"),
  createdAt: text("created_at").notNull(),
  remoteUserId: text("remote_user_id"),
});

export const userSettings = sqliteTable("user_settings", {
  ownerId: text("owner_id")
    .primaryKey()
    .references(() => appUser.id),
  notificationsEnabled: integer("notifications_enabled").notNull().default(1),
  notifyTimes: text("notify_times"), // JSON配列 例 ["11:00","17:00"]
  notifyMaxPerDay: integer("notify_max_per_day").notNull().default(1),
  resurfaceAfterDays: integer("resurface_after_days").notNull().default(90),
  notifPermissionStatus: text("notif_permission_status").notNull().default("unasked"),
  presetsSeededAt: text("presets_seeded_at"),
  // Pro課金のエンタイトルメント (docs/adr/0009-billing-and-entitlement.md)。
  // オフラインでも判定できるよう最後に確認できたPro状態をローカルにキャッシュする。
  proEntitlement: integer("pro_entitlement").notNull().default(0),
  proCheckedAt: text("pro_checked_at"), // 最後にRevenueCatで確認できた日時(UTC)
  // リサーフェシング通知の先行スケジュール計画(JSON配列、docs/specs/resurfacing.md)。
  // ローカル通知は発火時にコードを動かせないため、次回起動時にここから発火済みを判定して
  // last_suggested_atへ反映する。
  resurfacingPlan: text("resurfacing_plan"),
  // いま選んでいるリスト(docs/specs/lists.md)。NULL = 「すべて」。参照先が消えたら
  // リポジトリ側で NULL として扱う(FK は張らない。ALTER TABLE で後付けするため)。
  activeListId: text("active_list_id"),
  // 並び順・表示形式・最近使ったタグなどの表示設定(JSON、domain/models.ts AppPreferences)。
  preferences: text("preferences"),
  updatedAt: text("updated_at").notNull(),
});

export const importBatches = sqliteTable(
  "import_batches",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    sourceLabel: text("source_label"),
    fileName: text("file_name"),
    createdCount: integer("created_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    draftCount: integer("draft_count").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("idx_import_batches_owner").on(table.ownerId)],
);

export const restaurants = sqliteTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    name: text("name").notNull(),
    searchName: text("search_name").notNull().default(""),
    searchText: text("search_text").notNull().default(""), // 住所・店舗メモの正規化済み本文(横断検索用)
    sourceUrl: text("source_url"),
    sourceType: text("source_type").notNull(),
    normalizedUrl: text("normalized_url"),
    extraUrls: text("extra_urls"), // 2件目以降のURL(JSON配列)。1件目はsource_url

    urlLabels: text("url_labels"), // URL→名前と用途(JSON、src/domain/urlLabels.ts)
    nickname: text("nickname"), // 本人だけの呼び名。共有・地図・手渡しには使わない
    searchNickname: text("search_nickname").notNull().default(""),
    emoji: text("emoji"),
    thumbnailUrl: text("thumbnail_url"), // 表紙の写し。変更は photoRows.ts の writePhotos を通す
    nearestStation: text("nearest_station"),
    address: text("address"),
    priceRange: text("price_range"),
    memo: text("memo"), // 店舗メモ(訪問記録のメモとは別。行く前に見返す自由記述)
    phone: text("phone"), // 電話番号(入力した表記のまま)
    businessStatus: text("business_status"), // closed=閉業 / suspended=休業。NULL=営業中または未確認
    pinnedAt: text("pinned_at"), // ピン留めした日時。NULL=未ピン(docs/adr/0017-pinned-restaurants.md)
    // 通常ピンの解除条件(NULL=手動)。外れたかどうかは読むときに現在時刻と比べる。
    pinReleaseKind: text("pin_release_kind"),
    pinExpiresAt: text("pin_expires_at"),
    pinsChangedAt: text("pins_changed_at"), // ピンを最後に変えた日時。記録の取り消しで戻してよいかの判定用
    desireLevel: integer("desire_level").notNull().default(3),
    favorite: integer("favorite").notNull().default(0),
    personalRating: integer("personal_rating").notNull().default(0),
    hallOfFame: integer("hall_of_fame").notNull().default(0),
    visited: integer("visited").notNull().default(0),
    visitCount: integer("visit_count").notNull().default(0),
    archived: integer("archived").notNull().default(0),
    rawMetadata: text("raw_metadata"), // インポート補助情報など(JSON文字列)
    importBatchId: text("import_batch_id").references(() => importBatches.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    lastSuggestedAt: text("last_suggested_at"),
    lastVisitedAt: text("last_visited_at"),
    // ゴミ箱(docs/adr/follow-up/0002-trash-and-restore.md)。NULL=通常の店。読み出しは conditions.ts を通す。
    deletedAt: text("deleted_at"),
    deletionId: text("deletion_id"),
    restoreUntil: text("restore_until"),
  },
  (table) => [
    index("idx_restaurants_owner").on(table.ownerId),
    index("idx_restaurants_owner_deleted").on(table.ownerId, table.deletedAt),
    index("idx_restaurants_owner_archived_visited").on(
      table.ownerId,
      table.archived,
      table.visited,
    ),
    index("idx_restaurants_owner_archived_updated").on(
      table.ownerId,
      table.archived,
      table.updatedAt,
    ),
    index("idx_restaurants_owner_archived_created").on(
      table.ownerId,
      table.archived,
      table.createdAt,
    ),
    index("idx_restaurants_owner_archived_search_name").on(
      table.ownerId,
      table.archived,
      table.searchName,
    ),
    index("idx_restaurants_owner_archived_hof").on(
      table.ownerId,
      table.archived,
      table.hallOfFame,
    ),
    index("idx_restaurants_owner_archived_desire").on(
      table.ownerId,
      table.archived,
      table.desireLevel,
    ),
    index("idx_restaurants_owner_archived_favorite").on(
      table.ownerId,
      table.archived,
      table.favorite,
    ),
    index("idx_restaurants_owner_archived_rating").on(
      table.ownerId,
      table.archived,
      table.personalRating,
    ),
    index("idx_restaurants_owner_archived_last_visited").on(
      table.ownerId,
      table.archived,
      table.lastVisitedAt,
    ),
    index("idx_restaurants_normalized_url").on(table.ownerId, table.normalizedUrl),
    index("idx_restaurants_owner_archived_pinned").on(
      table.ownerId,
      table.archived,
      table.pinnedAt,
    ),
  ],
);

export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    name: text("name").notNull(),
    category: text("category").notNull(),
    icon: text("icon"),
    color: text("color"),
    isSystem: integer("is_system").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_tags_owner_category_name").on(table.ownerId, table.category, table.name),
  ],
);

export const genres = sqliteTable(
  "genres",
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
  (table) => [uniqueIndex("uq_genres_owner_name").on(table.ownerId, table.name)],
);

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

/** リスト(docs/specs/lists.md)。アプリ全体を切り替える文脈。ラベルと同じマスタ + 多対多。 */
export const lists = sqliteTable(
  "lists",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    name: text("name").notNull(),
    icon: text("icon"),
    color: text("color"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    // スマートリストの条件(版付きのJSON)。NULL=手で店を入れる固定リスト。
    rule: text("rule"),
  },
  (table) => [uniqueIndex("uq_lists_owner_name").on(table.ownerId, table.name)],
);

export const restaurantLists = sqliteTable(
  "restaurant_lists",
  {
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    listId: text("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    addedAt: text("added_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.restaurantId, table.listId] }),
    index("idx_restaurant_lists_list").on(table.listId),
  ],
);

/** 色付きピンの種類 (docs/specs/follow-up/pins-and-personalization.md PIN01)。 */
export const pinTypes = sqliteTable(
  "pin_types",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    name: text("name").notNull(),
    color: text("color").notNull(), // domain/pins.ts PIN_COLORS
    icon: text("icon").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: text("created_at").notNull(),
  },
  (table) => [uniqueIndex("uq_pin_types_owner_name").on(table.ownerId, table.name)],
);

/** 店に付けた色付きピン。通常ピンは restaurants.pinned_at が持つ。 */
export const restaurantPins = sqliteTable(
  "restaurant_pins",
  {
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    pinTypeId: text("pin_type_id")
      .notNull()
      .references(() => pinTypes.id, { onDelete: "cascade" }),
    pinnedAt: text("pinned_at").notNull(),
    releaseKind: text("release_kind").notNull().default("manual"),
    expiresAt: text("expires_at"),
  },
  (table) => [
    primaryKey({ columns: [table.restaurantId, table.pinTypeId] }),
    index("idx_restaurant_pins_type").on(table.pinTypeId),
  ],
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

export const restaurantTags = sqliteTable(
  "restaurant_tags",
  {
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.restaurantId, table.tagId] }),
    index("idx_restaurant_tags_tag").on(table.tagId),
    index("idx_restaurant_tags_tag_restaurant").on(table.tagId, table.restaurantId),
  ],
);

export const savedSearches = sqliteTable(
  "saved_searches",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    kind: text("kind").notNull(), // history | favorite
    name: text("name"), // favoriteのみ
    criteria: text("criteria").notNull(), // 正準化済みJSON (src/domain/searchCriteria.ts)
    criteriaKey: text("criteria_key").notNull(), // 履歴の重複判定用の正準キー
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("idx_saved_searches_owner_kind").on(table.ownerId, table.kind)],
);

export const decisionSessions = sqliteTable(
  "decision_sessions",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    mode: text("mode").notNull(),
    status: text("status").notNull(),
    filters: text("filters"), // JSON: area/genre/people/scene/budget/tagIds
    participantCount: integer("participant_count"),
    decidedRestaurantId: text("decided_restaurant_id").references(() => restaurants.id),
    recordPromptDismissedAt: text("record_prompt_dismissed_at"),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
    origin: text("origin"), // 決定モード以外の入口(today/detail)。NULL=決定モード、または導入前の行
    drawMethod: text("draw_method"), // ガチャの方式。NULL=ガチャ以外、または導入前の行
    drawCount: integer("draw_count"),
    replacesSessionId: text("replaces_session_id"), // 満席などで決め直した元の決定
    undoneAt: text("undone_at"),
    // 決定する前の提案日時。取り消したときに戻す。
    previousSuggestedAt: text("previous_suggested_at"),
  },
  (table) => [
    index("idx_sessions_owner_status").on(table.ownerId, table.status),
    index("idx_sessions_owner_completed").on(table.ownerId, table.completedAt),
  ],
);

export const decisionCandidates = sqliteTable(
  "decision_candidates",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => decisionSessions.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    score: integer("score"),
    rank: integer("rank"),
    swipeResult: text("swipe_result"),
    tally: integer("tally").notNull().default(0),
  },
  (table) => [index("idx_candidates_session").on(table.sessionId)],
);

export const viewHistory = sqliteTable(
  "view_history",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    viewedAt: text("viewed_at").notNull(),
  },
  (table) => [
    // 同じ店は最新閲覧1行に集約する(閲覧のたびviewed_atを更新)。
    uniqueIndex("uq_view_history_owner_restaurant").on(table.ownerId, table.restaurantId),
    index("idx_view_history_owner_viewed").on(table.ownerId, table.viewedAt),
  ],
);

export const visits = sqliteTable(
  "visits",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    decisionSessionId: text("decision_session_id").references(() => decisionSessions.id, {
      onDelete: "set null",
    }),
    visitedAt: text("visited_at").notNull(),
    rating: integer("rating"),
    memo: text("memo"),
    companion: text("companion"),
    revisit: text("revisit"),
    photoUri: text("photo_uri"),
    releasedPins: text("released_pins"), // この記録で外れたピン(JSON)。直後の取り消しで戻す
    createdAt: text("created_at").notNull(),
    // ゴミ箱。店と一緒に消した記録は、店と同じ deletion_id を持つ。
    deletedAt: text("deleted_at"),
    deletionId: text("deletion_id"),
    restoreUntil: text("restore_until"),
  },
  (table) => [
    index("idx_visits_owner_deleted").on(table.ownerId, table.deletedAt),
    index("idx_visits_restaurant").on(table.restaurantId),
    index("idx_visits_session").on(table.decisionSessionId),
    // 記録タブのタイムライン。owner_idで絞りvisited_at順に並べるページングを
    // 全件スキャン+ソートなしで返すため。idはページ境界を安定させるタイブレーク
    // (同日の記録はvisited_atが同値になる)。統計の訪問集計もこの索引に乗る。
    index("idx_visits_owner_visited_at").on(table.ownerId, table.visitedAt, table.id),
  ],
);

/**
 * とりあえず保存した下書き (docs/specs/drafts.md、docs/adr/0014-drafts.md)。
 * 店を特定する前の情報で、店舗(restaurants)には数えない。
 */
export const drafts = sqliteTable(
  "drafts",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUser.id),
    memo: text("memo"),
    imagePath: text("image_path"), // 端末内の相対パス images/<file>
    urls: text("urls"), // 入力順のURL(JSON配列、原文のまま)
    sourceType: text("source_type").notNull(),
    listId: text("list_id"), // 保存時に選んでいたリスト(候補)。FKは張らない
    formData: text("form_data"), // 入力途中の登録フォーム(版付きJSON)
    importBatchId: text("import_batch_id").references(() => importBatches.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("idx_drafts_owner_created").on(table.ownerId, table.createdAt)],
);

/** 店舗の写真 (docs/specs/follow-up/registration-and-search.md UX10)。並びの先頭が表紙。 */
export const restaurantPhotos = sqliteTable(
  "restaurant_photos",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    focusX: real("focus_x").notNull().default(0.5), // 見せたい位置(0〜1)
    focusY: real("focus_y").notNull().default(0.5),
  },
  (table) => [uniqueIndex("uq_restaurant_photos_path").on(table.restaurantId, table.path)],
);
