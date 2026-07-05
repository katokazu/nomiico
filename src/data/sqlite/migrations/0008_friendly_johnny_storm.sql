CREATE TABLE `view_history` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`restaurant_id` text NOT NULL,
	`viewed_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `app_user`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_view_history_owner_restaurant` ON `view_history` (`owner_id`,`restaurant_id`);--> statement-breakpoint
CREATE INDEX `idx_view_history_owner_viewed` ON `view_history` (`owner_id`,`viewed_at`);