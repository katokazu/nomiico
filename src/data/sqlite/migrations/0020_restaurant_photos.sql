-- 複数の店舗写真・愛称・絵文字・URLの名前 (docs/specs/follow-up/registration-and-search.md UX09・UX10・QUICK01・QUICK04・QUICK05)。
-- 表紙は並びの先頭。restaurants.thumbnail_url は表紙の写しで、一覧などの既存の読み取りに使う。
CREATE TABLE `restaurant_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`restaurant_id` text NOT NULL,
	`path` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`focus_x` real DEFAULT 0.5 NOT NULL,
	`focus_y` real DEFAULT 0.5 NOT NULL,
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_restaurant_photos_path` ON `restaurant_photos` (`restaurant_id`,`path`);
--> statement-breakpoint
INSERT INTO `restaurant_photos` (`id`, `restaurant_id`, `path`)
SELECT lower(hex(randomblob(16))), `id`, `thumbnail_url` FROM `restaurants`
WHERE `thumbnail_url` IS NOT NULL AND `thumbnail_url` <> '';
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `nickname` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `search_nickname` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `emoji` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `url_labels` text;
