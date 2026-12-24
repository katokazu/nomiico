-- ゴミ箱(docs/specs/follow-up/data-protection.md SAFE01、docs/adr/follow-up/0002-trash-and-restore.md)。
-- deleted_at が NULL の行だけを通常の一覧・集計・抽選で読む。deletion_id は1回の削除操作のまとまりで、
-- 店を戻すときに「一緒に消した訪問」だけを戻すために使う。restore_until は復元できる期限の目安。
ALTER TABLE `restaurants` ADD `deleted_at` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `deletion_id` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `restore_until` text;
--> statement-breakpoint
ALTER TABLE `visits` ADD `deleted_at` text;
--> statement-breakpoint
ALTER TABLE `visits` ADD `deletion_id` text;
--> statement-breakpoint
ALTER TABLE `visits` ADD `restore_until` text;
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_deleted` ON `restaurants` (`owner_id`,`deleted_at`);
--> statement-breakpoint
CREATE INDEX `idx_visits_owner_deleted` ON `visits` (`owner_id`,`deleted_at`);
