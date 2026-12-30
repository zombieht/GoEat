/**
 * 饭搭子 GoEat 数据库结构（Drizzle ORM / SQLite）
 *
 * 设计要点：
 * - 去掉 users.role：一账号多角色，做饭人按「每一餐」在 meals.cookId 上认领
 * - 菜品图片只存文件路径（imagePath），不再用 base64
 * - 包含 mealSchedules（自动饭局规则）与 settings（家庭配置）
 * - 单实例单家庭：无需 household 表
 */
import type { RecipeCard } from '../recipe/card'
import { sql } from 'drizzle-orm'
import {
  sqliteTable,
  text,
  integer,
  real,
  unique,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core'
import {
  NOTIFY_CHANNEL_TYPES,
  NOTIFY_EVENTS,
  type NotifyEvent,
} from '../notify/events'

const now = sql`(unixepoch())`

/** 时间统一用 unix 秒（integer），便于排序与 dayjs 转换 */

// ── 用户（家庭成员） ──
export const users = sqliteTable('users', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  sessionVersion: integer('session_version').notNull().default(0),
  avatarPath: text('avatar_path'),
  // 首位注册者 = 管理员
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at').notNull().default(now),
})

// ── 菜品库 ──
export const dishes = sqliteTable(
  'dishes',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    description: text('description'),
    instructions: text('instructions'),
    recipeCard: text('recipe_card', { mode: 'json' }).$type<RecipeCard>(),
    // 图片相对路径，如 dishes/<uuid>.webp（落盘存储，非 base64）
    imagePath: text('image_path'),
    // 标签：荤/素/汤/主食 等，JSON 数组存储
    tags: text('tags', { mode: 'json' }).$type<string[]>().default([]),
    status: text('status', { enum: ['active', 'archived'] })
      .notNull()
      .default('active'),
    createdBy: text('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    index('idx_dishes_page').on(t.status, t.createdAt, t.id),
    index('idx_dishes_name').on(t.name),
  ],
)

// 每道菜最多一项任务。运行中的 availableAt 为租约到期时间（Unix 秒）。
export const dishCoverJobs = sqliteTable(
  'dish_cover_jobs',
  {
    dishId: text('dish_id')
      .primaryKey()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['pending', 'running', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: integer('available_at').notNull().default(now),
    startedAt: integer('started_at'),
    leaseToken: text('lease_token'),
    lastError: text('last_error'),
  },
  (t) => [index('idx_cover_due').on(t.status, t.availableAt)],
)

// ── 饭局（一餐） ──
export const meals = sqliteTable(
  'meals',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text('title'),
    mealType: text('meal_type', {
      enum: ['breakfast', 'lunch', 'dinner'],
    }).notNull(),
    // 日期 YYYY-MM-DD（家庭时区下的自然日，用于唯一约束与展示）
    date: text('date').notNull(),
    diningTime: integer('dining_time').notNull(),
    orderDeadline: integer('order_deadline').notNull(),
    // 做饭人：按每一餐认领，可空
    cookId: text('cook_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status', {
      enum: ['ordering', 'cooking', 'done', 'cancelled'],
    })
      .notNull()
      .default('ordering'),
    // 是否由调度器自动创建
    isAuto: integer('is_auto', { mode: 'boolean' }).notNull().default(false),
    // 来源规则（自动创建时记录，用于幂等；规则删除后置空）
    scheduleId: text('schedule_id').references(() => mealSchedules.id, {
      onDelete: 'set null',
    }),
    createdBy: text('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    // 「快截止了」提醒是否已推送（避免每次心跳重复推送）
    deadlineReminded: integer('deadline_reminded', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('uniq_meals_schedule_date')
      .on(t.scheduleId, t.date)
      .where(sql`schedule_id IS NOT NULL`),
    index('idx_meals_status_deadline').on(t.status, t.orderDeadline),
    index('idx_meals_status_dining').on(t.status, t.diningTime),
    index('idx_meals_status').on(t.status),
    index('idx_meals_dining').on(t.diningTime, t.id),
    index('idx_meals_history')
      .on(t.diningTime, t.id)
      .where(sql`status IN ('done', 'cancelled')`),
    index('idx_meals_date').on(t.date),
    index('idx_meals_schedule').on(t.scheduleId),
  ],
)

// ── 点菜记录（谁点了什么） ──
export const orders = sqliteTable(
  'orders',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    mealId: text('meal_id')
      .notNull()
      .references(() => meals.id, { onDelete: 'cascade' }),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // 每人每餐每道菜一行，新订单固定为 1，保留历史份数
    quantity: integer('quantity').notNull().default(1),
    note: text('note'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    unique('uniq_order').on(t.mealId, t.dishId, t.userId),
    index('idx_orders_dish').on(t.dishId),
    index('idx_orders_meal_created').on(t.mealId, t.createdAt),
    index('idx_orders_meal').on(t.mealId),
    index('idx_orders_created').on(t.createdAt),
    index('idx_orders_user').on(t.userId),
  ],
)

// ── 餐后评价（轻量） ──
export const reviews = sqliteTable(
  'reviews',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    mealId: text('meal_id')
      .notNull()
      .references(() => meals.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [
    unique('uniq_review').on(t.mealId, t.userId),
    index('idx_reviews_meal').on(t.mealId),
  ],
)

// ── 自动饭局规则（管理员配置） ──
export const mealSchedules = sqliteTable('meal_schedules', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  // 规则名称（像闹钟标签，如「工作日午餐」「周末早午餐」）
  name: text('name').notNull().default('饭局'),
  mealType: text('meal_type', {
    enum: ['breakfast', 'lunch', 'dinner'],
  }).notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  // 用餐时间 HH:MM（家庭时区）
  diningTime: text('dining_time').notNull(),
  // 提前多少小时创建点菜（如 16 = 前一天 20:00 开次日 12:00 的午餐）
  createLeadHours: integer('create_lead_hours').notNull().default(16),
  // 点菜截止早于用餐多少分钟
  deadlineLeadMinutes: integer('deadline_lead_minutes').notNull().default(120),
  // 生效星期：0(周日)..6，JSON 数组
  weekdays: text('weekdays', { mode: 'json' })
    .$type<number[]>()
    .notNull()
    .default([0, 1, 2, 3, 4, 5, 6]),
  createdAt: integer('created_at').notNull().default(now),
})

// ── 家庭设置（键值表，单家庭） ──
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value'),
})

// ── 家里库存（冰箱 / 冷冻 / 常温） ──
export const pantryItems = sqliteTable(
  'pantry_items',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    // 数量可空：「有，但说不清多少」（如一把葱）
    quantity: real('quantity'),
    unit: text('unit'),
    location: text('location', { enum: ['fridge', 'freezer', 'pantry'] })
      .notNull()
      .default('fridge'),
    // 保质期 YYYY-MM-DD（家庭时区），可空
    expiresOn: text('expires_on'),
    note: text('note'),
    createdBy: text('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [
    index('idx_pantry_location').on(t.location),
    index('idx_pantry_expires_on').on(t.expiresOn),
  ],
)

// ── 消息推送渠道（企业微信 / 飞书 / 钉钉 / Bark / 通用 Webhook） ──
export const notifyChannels = sqliteTable('notify_channels', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull(),
  type: text('type', { enum: NOTIFY_CHANNEL_TYPES }).notNull(),
  // 历史明文字段，迁移后置空；新版本使用 encryptedUrl 加密存储。
  url: text('url').notNull(),
  encryptedUrl: text('encrypted_url'),
  allowPrivateNetwork: integer('allow_private_network', { mode: 'boolean' })
    .notNull()
    .default(false),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  events: text('events', { mode: 'json' })
    .$type<NotifyEvent[]>()
    .notNull()
    .default([...NOTIFY_EVENTS]),
  lastSentAt: integer('last_sent_at'),
  lastError: text('last_error'),
  createdAt: integer('created_at').notNull().default(now),
})

// ── 开放 API 令牌（以创建者身份调用 /api/v1） ──
export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    // 只存 SHA-256，明文仅在创建时展示一次
    tokenHash: text('token_hash').notNull().unique(),
    // 明文前缀，便于在列表里辨认
    prefix: text('prefix').notNull(),
    // 权限范围：write 允许读写，read 仅允许只读 GET 请求
    scope: text('scope', { enum: ['read', 'write'] })
      .notNull()
      .default('write'),
    // 过期时间戳（Unix 秒），为空表示永不过期
    expiresAt: integer('expires_at'),
    lastUsedAt: integer('last_used_at'),
    createdAt: integer('created_at').notNull().default(now),
  },
  (t) => [index('idx_api_tokens_user').on(t.userId)],
)

// 类型导出
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Dish = typeof dishes.$inferSelect
export type NewDish = typeof dishes.$inferInsert
export type Meal = typeof meals.$inferSelect
export type NewMeal = typeof meals.$inferInsert
export type Order = typeof orders.$inferSelect
export type NewOrder = typeof orders.$inferInsert
export type Review = typeof reviews.$inferSelect
export type NewReview = typeof reviews.$inferInsert
export type MealSchedule = typeof mealSchedules.$inferSelect
export type NewMealSchedule = typeof mealSchedules.$inferInsert
export type PantryItem = typeof pantryItems.$inferSelect
export type NotifyChannel = typeof notifyChannels.$inferSelect
export type ApiToken = typeof apiTokens.$inferSelect

// 由 SQLite 触发器在业务事务内更新，包含定时任务和开放 API 的写入。
export const syncClock = sqliteTable('sync_clock', {
  scope: text('scope').primaryKey(),
  revision: integer('revision').notNull().default(0),
})

// 收藏跟随成员账号。
export const favorites = sqliteTable(
  'favorites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dishId: text('dish_id')
      .notNull()
      .references(() => dishes.id, { onDelete: 'cascade' }),
  },
  (t) => [unique().on(t.userId, t.dishId)],
)

// 清单由订单实时计算，数据库只保存手动补充和勾选、忽略状态。
export const shoppingItems = sqliteTable(
  'shopping_items',
  {
    mealId: text('meal_id')
      .notNull()
      .references(() => meals.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label'),
    state: text('state', { enum: ['open', 'checked', 'hidden', 'synced'] })
      .notNull()
      .default('open'),
  },
  (t) => [unique().on(t.mealId, t.key)],
)
