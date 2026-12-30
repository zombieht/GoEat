-- 同一规则同一天保留最早创建的饭局，同秒按插入顺序决定。
CREATE TEMP TABLE duplicate_meals (id TEXT PRIMARY KEY, keeper TEXT NOT NULL);
--> statement-breakpoint
INSERT INTO duplicate_meals
SELECT id, keeper FROM (
  SELECT id, first_value(id) OVER (
    PARTITION BY schedule_id, date ORDER BY created_at, rowid
  ) AS keeper
  FROM meals WHERE schedule_id IS NOT NULL
) WHERE id <> keeper;
--> statement-breakpoint
-- 迁移关联记录，唯一键冲突时保留原饭局记录，剩余冲突行随重复饭局级联删除。
UPDATE OR IGNORE orders
SET meal_id = (SELECT keeper FROM duplicate_meals WHERE id = orders.meal_id)
WHERE meal_id IN (SELECT id FROM duplicate_meals);
--> statement-breakpoint
UPDATE OR IGNORE reviews
SET meal_id = (SELECT keeper FROM duplicate_meals WHERE id = reviews.meal_id)
WHERE meal_id IN (SELECT id FROM duplicate_meals);
--> statement-breakpoint
UPDATE OR IGNORE shopping_items
SET meal_id = (SELECT keeper FROM duplicate_meals WHERE id = shopping_items.meal_id)
WHERE meal_id IN (SELECT id FROM duplicate_meals);
--> statement-breakpoint
DELETE FROM meals WHERE id IN (SELECT id FROM duplicate_meals);
--> statement-breakpoint
DROP TABLE duplicate_meals;
--> statement-breakpoint
CREATE INDEX `idx_dishes_name` ON `dishes` (`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `uniq_meals_schedule_date` ON `meals` (`schedule_id`,`date`) WHERE schedule_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_meals_status_deadline` ON `meals` (`status`,`order_deadline`);--> statement-breakpoint
CREATE INDEX `idx_meals_status_dining` ON `meals` (`status`,`dining_time`);--> statement-breakpoint
CREATE INDEX `idx_orders_dish` ON `orders` (`dish_id`);--> statement-breakpoint
CREATE INDEX `idx_orders_meal_created` ON `orders` (`meal_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_pantry_expires_on` ON `pantry_items` (`expires_on`);
--> statement-breakpoint
DROP TRIGGER IF EXISTS sync_cooks_insert;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_insert AFTER INSERT ON meals
WHEN NEW.status IN ('cooking', 'done')
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sync_cooks_delete;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_delete AFTER DELETE ON meals
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sync_cooks_update;
--> statement-breakpoint
CREATE TRIGGER sync_cooks_update AFTER UPDATE OF cook_id, status, date ON meals
WHEN OLD.status <> NEW.status
  OR (NEW.status IN ('cooking', 'done') AND (OLD.cook_id IS NOT NEW.cook_id OR OLD.date <> NEW.date))
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('cooks', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sync_meals_update;
--> statement-breakpoint
CREATE TRIGGER sync_meals_update AFTER UPDATE OF date, dining_time, order_deadline, meal_type, title, cook_id, status ON meals
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('meals', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sync_users_update;
--> statement-breakpoint
CREATE TRIGGER sync_users_update AFTER UPDATE OF name, avatar_path ON users
BEGIN
  INSERT INTO sync_clock(scope, revision) VALUES ('members', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1;
END;
