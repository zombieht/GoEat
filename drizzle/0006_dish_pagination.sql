DROP INDEX `idx_dishes_status`;--> statement-breakpoint
CREATE INDEX `idx_dishes_page` ON `dishes` (`status`,`created_at`,`id`);