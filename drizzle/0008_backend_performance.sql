CREATE INDEX `idx_meals_dining` ON `meals` (`dining_time`,`id`);--> statement-breakpoint
CREATE INDEX `idx_meals_history` ON `meals` (`dining_time`,`id`) WHERE status IN ('done', 'cancelled');--> statement-breakpoint
CREATE INDEX `idx_orders_created` ON `orders` (`created_at`);
--> statement-breakpoint
DROP TRIGGER sync_reviews_insert;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_insert AFTER INSERT ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('reviews', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER sync_reviews_update;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_update AFTER UPDATE ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('reviews', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER sync_reviews_delete;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_delete AFTER DELETE ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('reviews', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER sync_orders_insert;
--> statement-breakpoint
CREATE TRIGGER sync_orders_insert AFTER INSERT ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('orders', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER sync_orders_update;
--> statement-breakpoint
CREATE TRIGGER sync_orders_update AFTER UPDATE ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('orders', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER sync_orders_delete;
--> statement-breakpoint
CREATE TRIGGER sync_orders_delete AFTER DELETE ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('orders', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_insert AFTER INSERT ON meals
WHEN NEW.cook_id IS NOT NULL AND NEW.status IN ('done', 'cooking')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_delete AFTER DELETE ON meals
WHEN OLD.cook_id IS NOT NULL AND OLD.status IN ('done', 'cooking')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_update AFTER UPDATE OF cook_id, status, date ON meals
WHEN (OLD.cook_id IS NOT NULL AND OLD.status IN ('done', 'cooking'))
  OR (NEW.cook_id IS NOT NULL AND NEW.status IN ('done', 'cooking'))
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_meals_insert AFTER INSERT ON meals
WHEN NEW.status IN ('done', 'cancelled')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_meals_delete AFTER DELETE ON meals
WHEN OLD.status IN ('done', 'cancelled')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_meals_update AFTER UPDATE ON meals
WHEN OLD.status IN ('done', 'cancelled') OR NEW.status IN ('done', 'cancelled')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_orders_insert AFTER INSERT ON orders
WHEN EXISTS (SELECT 1 FROM meals WHERE id IN (NEW.meal_id) AND status IN ('done', 'cancelled'))
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_orders_delete AFTER DELETE ON orders
WHEN EXISTS (SELECT 1 FROM meals WHERE id IN (OLD.meal_id) AND status IN ('done', 'cancelled'))
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_history_orders_update AFTER UPDATE ON orders
WHEN EXISTS (SELECT 1 FROM meals WHERE id IN (OLD.meal_id, NEW.meal_id) AND status IN ('done', 'cancelled'))
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('history', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
