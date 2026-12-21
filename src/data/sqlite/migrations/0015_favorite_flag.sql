-- お気に入り度(0..5)を廃止し、お気に入りかどうかのフラグにする(docs/domain-models/restaurant.md)。
-- 未リリースのため既存値は引き継がない。
DROP INDEX IF EXISTS `idx_restaurants_owner_archived_favorite`;
--> statement-breakpoint
ALTER TABLE `restaurants` DROP COLUMN `favorite_level`;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `favorite` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_favorite` ON `restaurants` (`owner_id`,`archived`,`favorite`);
