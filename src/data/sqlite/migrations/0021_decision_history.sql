-- 抽選の方式・件数と決定の訂正 (docs/specs/follow-up/decision.md PICK01〜07)。
-- 以前の行の方式・件数・入口は分からないので NULL のままにし、推定しない。
ALTER TABLE `decision_sessions` ADD `origin` text;
--> statement-breakpoint
ALTER TABLE `decision_sessions` ADD `draw_method` text;
--> statement-breakpoint
ALTER TABLE `decision_sessions` ADD `draw_count` integer;
--> statement-breakpoint
ALTER TABLE `decision_sessions` ADD `replaces_session_id` text;
--> statement-breakpoint
ALTER TABLE `decision_sessions` ADD `undone_at` text;
--> statement-breakpoint
ALTER TABLE `decision_sessions` ADD `previous_suggested_at` text;
--> statement-breakpoint
CREATE INDEX `idx_sessions_owner_completed` ON `decision_sessions` (`owner_id`,`completed_at`);
