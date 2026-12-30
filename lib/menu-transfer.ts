import 'server-only'
import { readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { strToU8, strFromU8 } from 'fflate'
import {
  ImportError,
  streamArchive,
  withArchive,
  type ArchiveFiles,
  type ArchiveEntry,
} from './menu-archive'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { cardSchema } from './recipe/card-schema'
import { recipeText, type RecipeCard } from './recipe/card'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { dishes, dishCoverJobs } from '@/lib/db/schema'
import { UPLOAD_DIR } from '@/lib/env'
import { deleteImage, saveImage } from '@/lib/images'
import { wakeCoverWorker } from '@/lib/services/dish-cover'

export { ImportError } from './menu-archive'
import { getSettings } from '@/lib/settings'

/**
 * 菜单导出 / 导入（分享给亲友、换设备、批量建库）。
 *
 * 导出：goeat-menu.zip = goeat-menu.json + images/*.webp
 * 导入支持：
 *  1. GoEat（及旧版 GanCook）导出的 .zip / .json
 *  2. 只有图片的 .zip：每张图一道菜，文件名即菜名，所在文件夹名即标签（荤菜/红烧肉.jpg）
 *  3. .txt / .csv：每行一道菜，「菜名 标签 标签」或「菜名,标签,标签」
 * 同名菜（忽略大小写）跳过；若原菜没图而导入的有图，则补上图片。
 */

export const MANIFEST = 'goeat-menu.json'
const LEGACY_MANIFEST = 'gancook-menu.json'
const ACCEPTED_MANIFESTS = [MANIFEST, LEGACY_MANIFEST] as const
export const MAX_IMPORT_BYTES = 60 * 1024 * 1024
const MAX_DISHES = 2000
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|tiff?)$/i

function isManifestName(name: string): boolean {
  return ACCEPTED_MANIFESTS.some((m) => name === m || name.endsWith(`/${m}`))
}

const manifestSchema = z.object({
  app: z.enum(['goeat', 'gancook']).optional(),
  version: z.number().int().optional(),
  dishes: z
    .array(
      z.object({
        name: z.string(),
        description: z.string().nullish(),
        instructions: z.string().nullish(),
        recipeCard: cardSchema.nullish(),
        tags: z.array(z.string()).nullish(),
        archived: z.boolean().optional(),
        image: z.string().nullish(),
      }),
    )
    .max(MAX_DISHES),
})

type ImportDish = {
  name: string
  description: string | null
  instructions: string | null
  recipeCard?: RecipeCard | null
  tags: string[]
  archived: boolean
  image: (() => Promise<Buffer>) | null
  /** 来自「图片压缩包」：图片就是这道菜本身，图片读不了就不建这道菜 */
  imageOnly?: boolean
}

export type ImportResult = {
  created: number
  skipped: number
  imagesAdded: number
  failedImages: number
}

// ── 导出 ──

export function buildMenuExport() {
  return streamArchive(menuEntries())
}

async function* menuEntries(): AsyncGenerator<ArchiveEntry> {
  const rows = db.select().from(dishes).orderBy(asc(dishes.createdAt)).all()
  const list = []
  let n = 0
  for (const d of rows) {
    let image: string | null = null
    if (d.imagePath) {
      const safe = normalize(d.imagePath)
      if (!safe.startsWith('..')) {
        try {
          const buf = await readFile(join(UPLOAD_DIR, safe))
          image = `images/${String(++n).padStart(3, '0')}.webp`
          yield { name: image, data: buf }
        } catch {
          // 图片文件丢失：仍导出文字信息
        }
      }
    }
    list.push({
      name: d.name,
      description: d.description,
      instructions: d.instructions,
      recipeCard: d.recipeCard,
      tags: d.tags ?? [],
      archived: d.status === 'archived',
      image,
    })
  }
  const manifest = {
    app: 'goeat',
    version: 1,
    exportedAt: new Date().toISOString(),
    family: getSettings().familyName,
    dishes: list,
  }
  yield { name: MANIFEST, data: strToU8(JSON.stringify(manifest)) }
}

// ── 导入 ──

const clean = (s: string | null | undefined, max: number) =>
  (s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max) || null

function cleanTags(tags: (string | null | undefined)[]): string[] {
  return [
    ...new Set(
      tags
        .map((t) => (t ?? '').trim().slice(0, 12))
        .filter((t) => t && !/^\d+$/.test(t)),
    ),
  ].slice(0, 6)
}

function fromManifest(
  json: unknown,
  files: ArchiveFiles | null,
  base = '',
): ImportDish[] {
  const parsed = manifestSchema.safeParse(json)
  if (!parsed.success) throw new ImportError('BAD_FILE')
  return parsed.data.dishes.map((d) => {
    const imgKey = d.image ? base + d.image.replace(/^\.?\//, '') : null
    return {
      name: d.name.trim().slice(0, 30),
      description: clean(d.description, 200),
      instructions: d.recipeCard
        ? recipeText(d.recipeCard)
        : clean(d.instructions, 50_000),
      recipeCard: d.recipeCard,
      tags: cleanTags(d.tags ?? []),
      archived: Boolean(d.archived),
      image: imgKey ? (files?.get(imgKey) ?? null) : null,
    }
  })
}

function fromImageFolder(files: ArchiveFiles): ImportDish[] {
  const paths = [...files.keys()]
    .filter((k) => IMAGE_EXT.test(k))
    .sort((a, b) => a.localeCompare(b, 'zh'))
    .slice(0, MAX_DISHES)
  // 「右键压缩文件夹」会多包一层同名目录：所有图片都在同一个顶层目录下时，这层不当标签
  const roots = new Set(
    paths.map((p) => (p.includes('/') ? p.split('/')[0] : '')),
  )
  const strip = roots.size === 1 && !roots.has('') ? 1 : 0
  return paths.map((path) => {
    const parts = path.split('/')
    const file = parts.pop()!
    const name = file
      .replace(IMAGE_EXT, '')
      .replace(/[_\-]+/g, ' ')
      .trim()
      .slice(0, 30)
    return {
      name,
      description: null,
      instructions: null,
      tags: cleanTags(parts.slice(strip)),
      archived: false,
      image: files.get(path)!,
      imageOnly: true,
    }
  })
}

function fromText(text: string): ImportDish[] {
  return (
    text
      .replace(/^﻿/, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .slice(0, MAX_DISHES)
      .map((line) => {
        const cols =
          line.includes(',') || line.includes('，')
            ? line.split(/[,，]/)
            : line.split(/\s+/)
        const [name, ...tags] = cols.map((c) => c.replace(/^"|"$/g, '').trim())
        return {
          name: name.slice(0, 30),
          description: null,
          instructions: null,
          tags: cleanTags(tags),
          archived: false,
          image: null,
        }
      })
      // 跳过 CSV 表头
      .filter((d, i) => !(i === 0 && /^(name|菜名|名称)$/i.test(d.name)))
  )
}

async function parseArchive(files: ArchiveFiles) {
  const keys = [...files.keys()]
  let matched: { key: string; manifestName: string } | null = null
  for (const manifestName of ACCEPTED_MANIFESTS) {
    const key = keys.find(
      (k) => k === manifestName || k.endsWith(`/${manifestName}`),
    )
    if (key) {
      matched = { key, manifestName }
      break
    }
  }
  if (matched) {
    const base = matched.key.slice(
      0,
      matched.key.length - matched.manifestName.length,
    )
    let json: unknown
    try {
      json = JSON.parse(strFromU8(await files.get(matched.key)!()))
    } catch {
      throw new ImportError('BAD_FILE')
    }
    return fromManifest(json, files, base)
  }
  return fromImageFolder(files)
}

export async function importMenu(file: File, userId: string) {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError('TOO_LARGE')
  if ((await file.slice(0, 2).text()) === 'PK') {
    return withArchive(
      file,
      (name) => isManifestName(name) || IMAGE_EXT.test(name),
      async (files) => importDishes(await parseArchive(files), userId),
    )
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.json')) {
    let json: unknown
    try {
      json = JSON.parse(await file.text())
    } catch {
      throw new ImportError('BAD_FILE')
    }
    return importDishes(fromManifest(json, null), userId)
  }
  if (lower.endsWith('.txt') || lower.endsWith('.csv')) {
    return importDishes(fromText(await file.text()), userId)
  }
  throw new ImportError('UNSUPPORTED')
}

async function importDishes(
  list: ImportDish[],
  userId: string,
): Promise<ImportResult> {
  list = list.filter((d) => d.name)
  if (list.length === 0) throw new ImportError('EMPTY')
  const existing = new Map(
    db
      .select({ id: dishes.id, name: dishes.name, imagePath: dishes.imagePath })
      .from(dishes)
      .all()
      .map((d) => [d.name.trim().toLowerCase(), d]),
  )
  const result: ImportResult = {
    created: 0,
    skipped: 0,
    imagesAdded: 0,
    failedImages: 0,
  }
  const seen = new Set<string>()

  // 图片转码留在事务之外，缩短机械盘上的写锁占用时间。
  const pending: (typeof dishes.$inferInsert)[] = []
  async function flush() {
    if (!pending.length) return
    try {
      db.transaction((tx) => {
        for (const row of pending) tx.insert(dishes).values(row).run()
      })
      result.created += pending.length
      pending.length = 0
    } catch (error) {
      for (const row of pending) {
        if (row.imagePath) await deleteImage(row.imagePath)
      }
      throw error
    }
  }

  for (const d of list) {
    const key = d.name.toLowerCase()
    if (seen.has(key)) {
      result.skipped++
      continue
    }
    seen.add(key)

    const prev = existing.get(key)
    if (prev?.imagePath || (prev && !d.image)) {
      result.skipped++
      continue
    }
    let imagePath: string | null = null
    if (d.image) {
      try {
        imagePath = await saveImage(await d.image(), 'dishes')
      } catch {
        result.failedImages++
        if (d.imageOnly) continue
      }
    }

    if (prev) {
      if (!imagePath) {
        result.skipped++
        continue
      }
      // 转码时菜品可能已被删除或补图，不覆盖并发保存的图片。
      let attached = false
      try {
        const cancelled = db.transaction((tx) => {
          const updated = tx
            .update(dishes)
            .set({ imagePath })
            .where(and(eq(dishes.id, prev.id), isNull(dishes.imagePath)))
            .run()
          if (!updated.changes) return null
          return tx
            .delete(dishCoverJobs)
            .where(eq(dishCoverJobs.dishId, prev.id))
            .run().changes
        })
        attached = cancelled !== null
        if (cancelled) wakeCoverWorker()
      } finally {
        if (!attached) await deleteImage(imagePath)
      }
      if (attached) result.imagesAdded++
      else result.skipped++
      continue
    }

    pending.push({
      name: d.name,
      description: d.description,
      instructions: d.instructions,
      recipeCard: d.recipeCard,
      tags: d.tags,
      imagePath,
      status: d.archived ? 'archived' : 'active',
      createdBy: userId,
    })
    if (pending.length === 100) await flush()
  }
  await flush()
  return result
}
