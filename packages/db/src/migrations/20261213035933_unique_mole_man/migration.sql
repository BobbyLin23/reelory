ALTER TABLE `lists` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `lists_user_position_idx` ON `lists` (`user_id`,`position`);