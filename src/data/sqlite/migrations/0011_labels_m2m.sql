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
