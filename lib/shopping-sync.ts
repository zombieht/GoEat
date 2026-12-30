import 'server-only'
import { db } from './db/client'
import { meals, shoppingItems, pantryItems } from './db/schema'
import { getSettings } from './settings'
import { nowSec, todayLocal } from './time'
import { and, eq } from 'drizzle-orm'
import {
  fmtQuantity,
  isTraceCookingUnit,
  normalizePantryInput,
  type PantryInput,
} from './pantry'
import { inferPantryLocation } from './pantry-quick'
import {
  canonicalIngredient,
  clovesPerHead,
  pantryMeasure,
  purchaseHint,
  roundQuantity,
  shoppingSection,
  slicesPerGinger,
  stemsPerBunch,
} from './shopping-rules'

export const MAX_SYNC_ITEMS = 50

type SyncableRow = Parameters<typeof shoppingSection>[0] & {
  trace?: boolean
  displayNeed: number | null
  displayAmount: number | null
  displayUnit: string
}
type CopyableRow = SyncableRow & { unit: string }
type StockInput = Pick<PantryInput, 'name' | 'quantity' | 'unit' | 'location'>

export function isShoppingCandidate(row: SyncableRow) {
  return ['food', 'aromatics', 'manual'].includes(shoppingSection(row))
}

export function formatShoppingCopyText(
  items: CopyableRow[],
  header: string,
  zh: boolean,
): string {
  const lines: string[] = []
  for (const row of items) {
    if (row.state === 'checked' || !isShoppingCandidate(row)) continue
    const hint = purchaseHint(row.name, row.need, row.unit, zh)
    const amount =
      row.displayNeed === null
        ? ''
        : fmtQuantity(row.displayNeed, row.displayUnit)
    const detail =
      hint && amount
        ? zh
          ? `${hint}（${amount}）`
          : `${hint} (${amount})`
        : hint || amount
    lines.push(`- ${row.name} ${detail}`.trimEnd())
  }
  return lines.length ? [header, ...lines].join('\n') : ''
}

const manualAmount =
  /(\d+(?:\.\d+)?)\s*(千克|公斤|毫升|kg|ml|lb|两|g|l|pcs|boxes|box|bags?|bottles?|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|头|瓣|枚|勺|张|杯|罐|棵|碗|份|箱)/i

// 仅供入库预览估算，不能用于库存扣减。按完整名称匹配，避免把小白菜当成白菜。
const purchaseSizes: [RegExp, string, number, string?, number?][] = [
  [/^大蒜$/, '头', 50, '瓣', clovesPerHead],
  [/^生姜$/, '块', 100, '片', slicesPerGinger],
  [/^(小葱|葱|香菜)$/, '把', 100, '根', stemsPerBunch],
  [/^(大白菜|白菜|圆白菜|卷心菜|包菜|紫甘蓝|西兰花|花菜|菜花)$/, '棵', 800],
  [/^(娃娃菜|生菜|油麦菜|芹菜|西芹|莴笋)$/, '棵', 300],
  [
    /^(菠菜|茼蒿|空心菜|油菜|上海青|小白菜|芥兰|菜心|苦菊|韭菜|蒜苗)$/,
    '把',
    250,
  ],
  [/^(内酯豆腐|嫩豆腐|日本豆腐|玉子豆腐)$/, '盒', 350],
  [/^(北豆腐|老豆腐|卤水豆腐|南豆腐|豆腐)$/, '块', 350],
  [/^(牛奶|豆浆)$/, '盒', 250],
  [/^(淡奶油|椰浆|酸奶)$/, '盒', 200],
  [
    /^(西红柿|土豆|洋葱|青椒|红椒|彩椒|甜椒|茄子|柠檬|苹果|梨|橙子)$/,
    '个',
    180,
  ],
  [/^鸡蛋$/, '个', 55],
  [
    /^(黄瓜|胡萝卜|白萝卜|青萝卜|山药|莲藕|玉米|丝瓜|苦瓜|大葱|火腿肠|香肠|腊肠)$/,
    '根',
    200,
  ],
]

function purchaseEstimate(name: string, quantity: number, unit: string) {
  const key = canonicalIngredient(name)
  const rule = purchaseSizes.find(([pattern]) => pattern.test(key))
  if (!rule) return null
  const [, target, size, smallUnit, count] = rule
  if (unit.trim() === target) return null
  const [base, factor] = pantryMeasure(key, unit)
  const volume = base === '毫升' && /^(牛奶|豆浆|淡奶油|椰浆|酸奶)$/.test(key)
  const divisor =
    base === smallUnit ? count : base === '克' || volume ? size : null
  if (!divisor) return null
  return {
    quantity: Math.max(1, Math.ceil((quantity * factor) / divisor)),
    unit: target,
  }
}

export function shoppingRowToPantryDraft(row: SyncableRow) {
  const section = shoppingSection(row)
  let name = row.name.trim()
  let quantity = row.displayNeed ?? row.displayAmount
  let unit = row.displayUnit || null
  const manual = row.key.startsWith('manual:')
  const trace = !manual && (row.trace || isTraceCookingUnit(unit))
  if (manual) {
    const match = name.match(manualAmount)
    const rest = match && name.replace(match[0], '').replace(/\s+/g, ' ').trim()
    name = rest || name
    quantity = match && rest ? Number(match[1]) : null
    unit = match && rest ? match[2] : null
  } else if (trace) {
    quantity = null
    unit = null
  } else if (quantity !== null && unit) {
    const estimate = purchaseEstimate(name, quantity, unit)
    if (estimate) {
      quantity = estimate.quantity
      unit = estimate.unit
    }
  }
  return {
    key: row.key,
    name,
    quantity,
    unit,
    location: inferPantryLocation(name),
    defaultSelected:
      !trace && !row.staple && (section === 'food' || section === 'manual'),
  }
}

export function completeShoppingAndSyncPantry(
  mealId: string,
  userId: string,
  options: { checkKeys: string[]; pantryItems: StockInput[] },
): { checked: number; synced: number } {
  return db.transaction(
    (tx) => {
      const settings = getSettings()
      if (!settings.shoppingEnabled) throw new Error('shoppingDisabled')
      const meal = tx.select().from(meals).where(eq(meals.id, mealId)).get()
      if (!meal) throw new Error('mealNotFound')
      if (meal.status === 'cancelled') throw new Error('mealCancelled')
      if (options.pantryItems.length > MAX_SYNC_ITEMS)
        throw new Error('tooManyItems')

      let checked = 0
      for (const key of new Set(options.checkKeys)) {
        if (key.startsWith('manual:')) {
          checked += tx
            .update(shoppingItems)
            .set({ state: 'checked' })
            .where(
              and(eq(shoppingItems.mealId, mealId), eq(shoppingItems.key, key)),
            )
            .run().changes
        } else {
          tx.insert(shoppingItems)
            .values({ mealId, key, state: 'checked' })
            .onConflictDoUpdate({
              target: [shoppingItems.mealId, shoppingItems.key],
              set: { state: 'checked' },
            })
            .run()
          checked++
        }
      }

      const today = todayLocal(settings.timezone)
      const stock = options.pantryItems.length
        ? tx.select().from(pantryItems).all()
        : []
      for (const raw of options.pantryItems) {
        const parsed = normalizePantryInput(raw)
        if (!parsed.ok) throw new Error(parsed.error)
        const { name, quantity, unit, location } = parsed.value
        const key = canonicalIngredient(name)
        const matches = stock.filter(
          (item) => canonicalIngredient(item.name) === key,
        )
        const [base, factor] = pantryMeasure(key, unit)
        const existing =
          matches.find(
            (item) =>
              item.quantity !== null &&
              item.quantity > 0 &&
              (!item.expiresOn || item.expiresOn >= today) &&
              quantity !== null &&
              pantryMeasure(key, item.unit)[0] === base,
          ) ?? matches.find((item) => item.quantity === 0)
        if (!existing) {
          // 数量不明或单位不兼容时独立记录，避免覆盖旧库存。
          stock.push(
            tx
              .insert(pantryItems)
              .values({ name, quantity, unit, location, createdBy: userId })
              .returning()
              .get(),
          )
          continue
        }
        const patch: Partial<typeof existing> = { updatedAt: nowSec() }
        if (existing.quantity === 0) {
          Object.assign(patch, { quantity, unit, location, expiresOn: null })
        } else if (existing.quantity !== null && quantity !== null) {
          const total =
            existing.quantity +
            (quantity * factor) / pantryMeasure(key, existing.unit)[1]
          if (total > 99_999) throw new Error('quantityInvalid')
          patch.quantity = roundQuantity(total)
        }
        tx.update(pantryItems)
          .set(patch)
          .where(eq(pantryItems.id, existing.id))
          .run()
        Object.assign(existing, patch)
      }
      return { checked, synced: options.pantryItems.length }
    },
    { behavior: 'immediate' },
  )
}
