import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test, type TestContext } from 'node:test'
import Database from 'better-sqlite3'
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core'
import { STEP } from '../lib/heatmap'

let browser: Browser
let db: Database.Database
let url: string
let session: string

let cleanup: (() => Promise<void>) | undefined
after(() => cleanup?.())

before(
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'goeat-browser-'))
    process.env.DATA_DIR = dir
    process.env.AUTH_SECRET = randomUUID()
    const { signSession } = await import('../lib/auth/session')
    const server = spawn(
      process.execPath,
      [
        'node_modules/next/dist/bin/next',
        'start',
        '-H',
        '127.0.0.1',
        '-p',
        '0',
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    )
    cleanup = async () => {
      await browser?.close()
      db?.close()
      if (server.exitCode === null && !server.signalCode) {
        const exited = once(server, 'exit')
        server.kill()
        await exited
      }
      await rm(dir, { recursive: true, force: true })
    }
    url = await new Promise<string>((resolve, reject) => {
      server.once('exit', () => reject(new Error('请先运行 npm run build')))
      server.stdout.on('data', (chunk) => {
        const match = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)
        if (match) resolve(match[0])
      })
    })
    await fetch(url + '/login')
    db = new Database(join(dir, 'app.db'), { fileMustExist: true })
    db.exec(
      "INSERT INTO users(id,name,password_hash,is_admin) VALUES('u','Test','x',1)",
    )
    session = await signSession({ userId: 'u', name: 'Test', isAdmin: true })
    browser = await chromium.launch({ channel: 'chrome' })
  },
  { timeout: 30000 },
)

async function openPage(t: TestContext, path: string) {
  const page = await browser.newPage({
    baseURL: url,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  await page
    .context()
    .addCookies([{ name: 'goeat_session', value: session, url }])
  const sync = path === '/me' ? null : page.waitForRequest(/\/api\/sync\?/)
  await page.goto(path)
  await sync
  return page
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).first()
}

async function dismiss(page: Page, trigger: Locator) {
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.waitForFunction(
    (el) => document.activeElement === el,
    await trigger.elementHandle(),
  )
}

test('菜谱链接显示解析错误，重试成功后预填菜名', async (t) => {
  const page = await openPage(t, '/dishes')
  await button(page, '添加').click()
  await button(page, '从菜谱链接导入').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('textarea').first().fill('无效文本')
  const parse = button(page, '解析并预填')
  await parse.click()
  await dialog.getByText(/请粘贴有效/).waitFor()
  // 复用真实 Server Action 的响应格式，替换解析结果，避免访问外部菜谱网站。
  await page.route('**/dishes', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const response = await route.fetch()
    const recipe = {
      name: '红烧肉',
      description: '示例',
      instructions: '炖煮',
      tags: [],
      imageToken: null,
      imagePreviewPath: null,
    }
    const body = (await response.text()).replace(
      /^(\w+:)\{"ok":false,.*\}$/m,
      '$1' + JSON.stringify({ ok: true, recipe }),
    )
    await route.fulfill({ response, body })
  })
  await parse.click()
  await dialog.getByText('已解析，请检查内容后再添加。').waitFor()
  assert.equal(await page.locator('#dish-name').inputValue(), '红烧肉')
})

test('菜单上传中重开仍禁止重复提交，并显示完成结果', async (t) => {
  const page = await openPage(t, '/dishes')
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  t.after(() => release())
  await page.route('**/api/dishes/import', async (route) => {
    await gate
    await route.fulfill({
      json: {
        ok: true,
        created: 1,
        skipped: 0,
        imagesAdded: 0,
        failedImages: 0,
      },
    })
  })
  const trigger = button(page, '导入 / 导出菜单')
  await trigger.click()
  const file = page.getByRole('dialog').locator('input[type=file]')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('dialog').getByText('导入菜单', { exact: true }).click()
  const uploading = page.waitForRequest('**/api/dishes/import')
  await (
    await chooser
  ).setFiles({
    name: 'test.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('番茄'),
  })
  await uploading
  await page.getByText('正在导入…').waitFor()
  await dismiss(page, trigger)
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').waitFor()
  await page.getByText('正在导入…').waitFor()
  assert.ok(await file.isDisabled())
  await dismiss(page, trigger)
  // 导入成功会刷新菜品列表。等刷新开始后再打开，检查关闭期间收到的结果。
  const refreshed = page.waitForRequest(
    (request) =>
      request.headers().rsc === '1' &&
      new URL(request.url()).pathname === '/dishes',
  )
  release()
  await refreshed
  await trigger.click()
  await page.getByRole('dialog').getByText('新增 1 道').waitFor()
})

for (const [path, name] of [
  ['/dishes', '添加'],
  ['/dishes', '导入 / 导出菜单'],
  ['/home', '新建饭局'],
]) {
  test(name + '关闭后恢复触发器焦点', async (t) => {
    const page = await openPage(t, path)
    const trigger = button(page, name)
    await trigger.press('Enter')
    await page.getByRole('dialog').waitFor()
    await dismiss(page, trigger)
  })
}

test('头像保存后释放原图与预览地址', async (t) => {
  const page = await openPage(t, '/me')
  await page.evaluate(() => {
    const live = new Set<string>()
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = (blob) => {
      const src = createObjectURL(blob)
      live.add(src)
      document.body.dataset.live = String(live.size)
      return src
    }
    URL.revokeObjectURL = (src) => {
      live.delete(src)
      document.body.dataset.live = String(live.size)
      revokeObjectURL(src)
    }
  })
  await page.getByRole('button', { name: /Test/ }).first().click()
  const profile = page.getByRole('dialog', { name: '编辑资料' })
  await profile.locator('input[type=file]').setInputFiles('public/icon-192.png')
  await page
    .getByRole('dialog', { name: '裁剪头像' })
    .getByRole('button', { name: '保存' })
    .click()
  await profile.locator('img[src^="blob:"]').waitFor()
  assert.equal(await page.locator('body').getAttribute('data-live'), '1')
  await profile.getByRole('button', { name: '保存' }).click()
  await profile.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('body').getAttribute('data-live'), '0')
})

test('贡献墙实时刷新时更新悬停格提示，离开后清除', async (t) => {
  // 先创建一场历史饭局，否则空贡献墙不会渲染热力图。
  db.exec(`INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,cook_id,status)
    VALUES('m',date('now','-7 days'),unixepoch(),'lunch',unixepoch(),'u','done')`)
  const page = await openPage(t, '/wall')
  const canvas = page.locator('canvas').first()
  const today = (await canvas.getAttribute('aria-label'))!.slice(-10)
  const x = await canvas.evaluate((el) => el.clientWidth - 5)
  await canvas.hover({
    position: { x, y: new Date(today).getUTCDay() * STEP + 5 },
  })
  assert.equal(await canvas.getAttribute('title'), today + ' · 0 次')
  db.prepare("UPDATE meals SET date = ? WHERE id = 'm'").run(today)
  await page.locator('canvas[title="' + today + ' · 1 次"]').waitFor()
  await page.mouse.move(0, 0)
  assert.equal(await canvas.getAttribute('title'), '')
})

test('公开图册使用全屏灯箱缩放并支持键盘切换与关闭', async (t) => {
  const page = await browser.newPage({
    baseURL: url,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  await page.goto('/cookbook')
  await page.locator('main .grid button').first().click()
  const lightbox = page.locator('dialog.mf-lightbox[open]')
  await lightbox.waitFor()
  await lightbox.getByRole('button', { name: '放大' }).click()
  await lightbox.getByText('150%').waitFor()
  await page.keyboard.press('ArrowRight')
  await lightbox.getByText('100%').waitFor()
  await page.keyboard.press('Escape')
  await lightbox.waitFor({ state: 'hidden' })
})

test('编辑资料保存后弹出全局 Toast 提示并支持手动关闭', async (t) => {
  const page = await openPage(t, '/me')
  await page.getByRole('button', { name: /Test/ }).first().click()
  const profile = page.getByRole('dialog', { name: '编辑资料' })
  await profile.getByRole('button', { name: '保存' }).click()
  await profile.waitFor({ state: 'hidden' })
  const region = page.getByRole('region', { name: '消息提示' })
  await region.getByText('已保存').waitFor()
  await region.getByRole('button', { name: '关闭' }).click()
  await region.getByText('已保存').waitFor({ state: 'hidden' })
})

test('购物清单跨饭局同步家庭常备品，仅本餐加入待购，勾选后刷新保留', async (t) => {
  db.exec(`INSERT OR REPLACE INTO settings(key,value) VALUES('shoppingEnabled','1');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES('shop1','2030-01-01',unixepoch(),'lunch',unixepoch(),'done'),
            ('shop2','2030-01-02',unixepoch(),'lunch',unixepoch(),'done');
    INSERT INTO dishes(id,name,instructions)
      VALUES('shopping-dish','炒菜','食材：土豆 500 克、大蒜二十瓣、盐少许、豆瓣酱 1 勺');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
      VALUES('so1','shop1','shopping-dish','u'), ('so2','shop2','shopping-dish','u')`)
  const page = await openPage(t, '/meals/shop1/shopping')
  await page.setViewportSize({ width: 375, height: 812 })
  const other = await openPage(t, '/meals/shop2/shopping')
  const progress = (value: string) =>
    page.getByText('已买 ' + value + ' 项').waitFor()
  await progress('0 / 3')
  await page.getByText('约 2 头').waitFor()
  await page.getByText('500 克').waitFor()
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await button(page, '管理 豆瓣酱').click()
  await button(page, '设为家庭常备品').click()
  await progress('0 / 2')
  await other.getByText('已买 0 / 2 项').waitFor()
  await page.locator('summary').filter({ hasText: '常备品' }).click()
  await button(page, '加入待购 盐').click()
  await progress('0 / 3')
  await page.getByRole('checkbox', { name: /盐/ }).click()
  await progress('1 / 3')
  await page
    .locator('[aria-busy="false"]')
    .filter({ hasText: '豆瓣酱' })
    .first()
    .waitFor()
  await page.reload()
  await progress('1 / 3')
  await other.reload()
  await other.getByText('已买 0 / 2 项').waitFor()
  await other.locator('summary').filter({ hasText: '常备品' }).click()
  await button(other, '管理 豆瓣酱').click()
  await button(other, '取消家庭常备品').click()
  await progress('1 / 4')
})
