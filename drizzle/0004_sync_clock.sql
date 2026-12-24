CREATE TABLE sync_clock (
  scope text PRIMARY KEY NOT NULL,
  revision integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER sync_meals_insert AFTER INSERT ON meals
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_meals_update AFTER UPDATE ON meals
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_meals_delete AFTER DELETE ON meals
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_orders_insert AFTER INSERT ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_orders_update AFTER UPDATE ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_orders_delete AFTER DELETE ON orders
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_insert AFTER INSERT ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_update AFTER UPDATE ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_reviews_delete AFTER DELETE ON reviews
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_dishes_insert AFTER INSERT ON dishes
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('dishes', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_dishes_update AFTER UPDATE ON dishes
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('dishes', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_dishes_delete AFTER DELETE ON dishes
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('dishes', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_pantry_items_insert AFTER INSERT ON pantry_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('pantry', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_pantry_items_update AFTER UPDATE ON pantry_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('pantry', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_pantry_items_delete AFTER DELETE ON pantry_items
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('pantry', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_users_insert AFTER INSERT ON users
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('members', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_users_update AFTER UPDATE ON users
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('members', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER sync_users_delete AFTER DELETE ON users
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('members', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
