ALTER TABLE `restaurants` ADD `search_name` text NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE `restaurants` SET `search_name` = lower(`name`) WHERE `search_name` = '';
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_updated` ON `restaurants` (`owner_id`,`archived`,`updated_at`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_created` ON `restaurants` (`owner_id`,`archived`,`created_at`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_search_name` ON `restaurants` (`owner_id`,`archived`,`search_name`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_area` ON `restaurants` (`owner_id`,`archived`,`area`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_genre` ON `restaurants` (`owner_id`,`archived`,`genre`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_hof` ON `restaurants` (`owner_id`,`archived`,`hall_of_fame`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_desire` ON `restaurants` (`owner_id`,`archived`,`desire_level`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_favorite` ON `restaurants` (`owner_id`,`archived`,`favorite_level`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_rating` ON `restaurants` (`owner_id`,`archived`,`personal_rating`);
--> statement-breakpoint
CREATE INDEX `idx_restaurants_owner_archived_last_visited` ON `restaurants` (`owner_id`,`archived`,`last_visited_at`);
--> statement-breakpoint
CREATE INDEX `idx_restaurant_tags_tag_restaurant` ON `restaurant_tags` (`tag_id`,`restaurant_id`);
