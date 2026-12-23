-- とりあえず保存・あとで整理(docs/specs/drafts.md、docs/adr/0014-drafts.md)。
-- list_id は外部キーを張らない。保存時のリストが削除されたことを登録時に知らせるため、参照先の有無は読み出し時に判定する。
CREATE TABLE `drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`memo` text,
	`image_path` text,
	`urls` text,
	`source_type` text NOT NULL,
	`list_id` text,
	`form_data` text,
	`import_batch_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `app_user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_drafts_owner_created` ON `drafts` (`owner_id`,`created_at`);
--> statement-breakpoint
ALTER TABLE `import_batches` ADD `draft_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- ピン留め(docs/specs/pinned-restaurants.md、docs/adr/0017-pinned-restaurants.md)。NULL = 未ピン。
ALTER TABLE `restaurants` ADD `pinned_at` text;
--> statement-breakpoint
-- 電話番号(C4)と営業状態(C6)。business_status は NULL = 営業中または未確認。
ALTER TABLE `restaurants` ADD `phone` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `business_status` text;
--> statement-breakpoint
-- 横断検索(B1)用の正規化済み本文。既存行は起動時に一度だけ作り直す(bootstrap.ts)。
ALTER TABLE `restaurants` ADD `search_text` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_pinned` ON `restaurants` (`owner_id`,`archived`,`pinned_at`);
--> statement-breakpoint
-- 並び順・表示形式・最近使ったタグなど、端末内の表示設定(JSON)。
ALTER TABLE `user_settings` ADD `preferences` text;
