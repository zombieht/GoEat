CREATE TABLE `dish_cover_jobs` (
	`dish_id` text PRIMARY KEY NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`available_at` integer DEFAULT (unixepoch()) NOT NULL,
	`lease_token` text,
	`last_error` text,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_cover_due` ON `dish_cover_jobs` (`status`,`available_at`);