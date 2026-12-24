CREATE TABLE `favorites` (
	`user_id` text NOT NULL,
	`dish_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dish_id`) REFERENCES `dishes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `favorites_user_id_dish_id_unique` ON `favorites` (`user_id`,`dish_id`);--> statement-breakpoint
CREATE TABLE `shopping_items` (
	`meal_id` text NOT NULL,
	`key` text NOT NULL,
	`label` text,
	`state` text DEFAULT 'open' NOT NULL,
	FOREIGN KEY (`meal_id`) REFERENCES `meals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_items_meal_id_key_unique` ON `shopping_items` (`meal_id`,`key`);
--> statement-breakpoint
CREATE TRIGGER sync_shopping_insert AFTER INSERT ON shopping_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shopping', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;

--> statement-breakpoint
CREATE TRIGGER sync_shopping_update AFTER UPDATE ON shopping_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shopping', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;

--> statement-breakpoint
CREATE TRIGGER sync_shopping_delete AFTER DELETE ON shopping_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shopping', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;

--> statement-breakpoint
CREATE TRIGGER sync_shoppingEnabled_insert AFTER INSERT ON settings WHEN NEW.key = 'shoppingEnabled'
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shoppingEnabled', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;

--> statement-breakpoint
CREATE TRIGGER sync_shoppingEnabled_update AFTER UPDATE ON settings WHEN NEW.key = 'shoppingEnabled'
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shoppingEnabled', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;

--> statement-breakpoint
CREATE TRIGGER sync_shoppingEnabled_delete AFTER DELETE ON settings WHEN OLD.key = 'shoppingEnabled'
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('shoppingEnabled', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
