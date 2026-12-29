ALTER TABLE `notify_channels` ADD `encrypted_url` text;--> statement-breakpoint
ALTER TABLE `notify_channels` ADD `allow_private_network` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `notify_channels` ADD `last_sent_at` integer;--> statement-breakpoint
ALTER TABLE `notify_channels` ADD `last_error` text;