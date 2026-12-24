// Rebuild from the image edition's checkout and matching JPEG directory.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import sharp from 'sharp'

const [checkout, images] = process.argv.slice(2)
const categories = {
  meat_dish: '荤菜',
  vegetable_dish: '素菜',
  aquatic: '海鲜',
  soup: '汤',
  staple: '主食',
  breakfast: '早餐',
  dessert: '甜点',
  drink: '饮品',
  condiment: '调料',
  'semi-finished': '半成品',
  tips: '厨房技巧',
}
const highlights = [
  '西红柿炒鸡蛋',
  '红烧肉',
  '蒜蓉西兰花',
  '宫保鸡丁',
  '玉米排骨汤',
  '清蒸鲈鱼',
  '红烧茄子',
  '可乐鸡翅',
  '鱼香肉丝',
  '蛋炒饭',
]
const catalog = []
mkdirSync('public/recipes', { recursive: true })
for (const [category, tag] of Object.entries(categories)) {
  const dir = join(checkout, 'public/content/dishes', category)
  const documents = readdirSync(dir, { recursive: true })
  for (const file of readdirSync(
    join(checkout, 'public/images/dishes', category),
  )) {
    if (!file.endsWith('.jpeg')) continue
    const name = basename(file, '.jpeg')
    const id = createHash('sha256')
      .update(category + '/' + name)
      .digest('hex')
      .slice(0, 16)
    const image = sharp(join(images, category, file))
    const { width, height } = await image.metadata()
    if (!width || height < 1000) throw Error(file)
    if (!process.env.COVERS_ONLY)
      await image
        .clone()
        .resize({ height: 1600, withoutEnlargement: true })
        .webp({ quality: 90 })
        .toFile('public/recipes/' + id + '.webp')
    await image
      .extract({
        left: 0,
        top: Math.round(height * 0.037),
        width,
        height: Math.round(height * 0.26),
      })
      .resize(540)
      .webp({ quality: 86 })
      .toFile('public/recipes/' + id + '-cover.webp')
    const document = documents.find(
      (p) => basename(p) === (name === '红烧肉' ? '南派红烧肉' : name) + '.md',
    )
    if (!document) throw Error(name)
    const instructions = readFileSync(join(dir, document), 'utf8')
      .replace(/^# .*$/m, '')
      .replace(/!\[[^\]]*\]\(.*?\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^#+\s+/gm, '')
      .replace(/\*\*/g, '')
      .replace(/^[-*] /gm, '• ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    catalog.push({ id, name, category, tag, instructions })
  }
}
const rank = (d) =>
  highlights.includes(d.name) ? highlights.indexOf(d.name) : 100
catalog.sort((a, b) => rank(a) - rank(b))
writeFileSync('lib/catalog.json', JSON.stringify(catalog, null, 2) + '\n')
