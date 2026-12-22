-- リスト分け(docs/specs/lists.md、docs/adr/0011-lists-as-context.md)。
CREATE TABLE `lists` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`icon` text,
	`color` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `app_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_lists_owner_name` ON `lists` (`owner_id`,`name`);
--> statement-breakpoint
CREATE TABLE `restaurant_lists` (
	`restaurant_id` text NOT NULL,
	`list_id` text NOT NULL,
	`added_at` text NOT NULL,
	PRIMARY KEY(`restaurant_id`, `list_id`),
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`list_id`) REFERENCES `lists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_restaurant_lists_list` ON `restaurant_lists` (`list_id`);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `active_list_id` text;
