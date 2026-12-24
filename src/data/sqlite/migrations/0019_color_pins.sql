CREATE TABLE `pin_types` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`icon` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `app_user`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_pin_types_owner_name` ON `pin_types` (`owner_id`,`name`);
--> statement-breakpoint
CREATE TABLE `restaurant_pins` (
	`restaurant_id` text NOT NULL,
	`pin_type_id` text NOT NULL,
	`pinned_at` text NOT NULL,
	`release_kind` text DEFAULT 'manual' NOT NULL,
	`expires_at` text,
	PRIMARY KEY(`restaurant_id`, `pin_type_id`),
	FOREIGN KEY (`restaurant_id`) REFERENCES `restaurants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`pin_type_id`) REFERENCES `pin_types`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_restaurant_pins_type` ON `restaurant_pins` (`pin_type_id`);
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `pin_release_kind` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `pin_expires_at` text;
--> statement-breakpoint
ALTER TABLE `restaurants` ADD `pins_changed_at` text;
--> statement-breakpoint
ALTER TABLE `visits` ADD `released_pins` text;
