import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test, type TestContext } from 'node:test'
import { createServer } from 'node:http'
import sharp from 'sharp'
import Database from 'better-sqlite3'
import {
  chromium,
  type Browser,
  type Locator,
  type Page,
} from 'playwright-core'
import { encryptApiKey, decryptApiKey } from '../lib/llm/credentials'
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
    process.env.LLM_ENCRYPTION_KEY = randomBytes(32).toString('hex')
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
  const sync = ['/me', '/admin'].includes(path)
    ? null
    : page.waitForRequest(/\/api\/sync\?/)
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

async function openDishFromHome(t: TestContext) {
  const page = await openPage(t, '/home')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('nav a[href="/dishes"]:visible').first().click()
  await page.waitForURL('**/dishes')
  await page.locator('.dish-grid button img[src*="howtocook-"]').first().click()
  await page.getByRole('dialog').waitFor()
  return page
}

test('返回依次关闭图解、菜品详情，最后返回首页', async (t) => {
  const page = await openDishFromHome(t)
  const detail = page.locator('[role="dialog"]')
  await detail.locator('img[src^="/recipes/"]').click()
  const lightbox = page.locator('dialog[open]')
  await lightbox.waitFor()
  await page.goBack()
  await lightbox.waitFor({ state: 'detached' })
  assert.ok(await detail.isVisible())
  assert.equal(page.url(), url + '/dishes')
  await page.goBack()
  await detail.waitFor({ state: 'detached' })
  assert.equal(page.url(), url + '/dishes')
  await page.goBack()
  await page.waitForURL('**/home')
})

test('原生灯箱取消后，返回只关闭菜品详情', async (t) => {
  const page = await openDishFromHome(t)
  const detail = page.locator('[role="dialog"]')
  const token = await page.evaluate(() => history.state.__goeatOverlay)
  await detail.locator('img[src^="/recipes/"]').click()
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await page.waitForFunction((id) => history.state?.__goeatOverlay === id, token)
  assert.ok(await detail.isVisible())
  await page.goBack()
  await detail.waitFor({ state: 'detached' })
  assert.equal(page.url(), url + '/dishes')
})

test('返回先关闭裁剪器，再关闭编辑资料弹窗', async (t) => {
  const page = await openPage(t, '/me')
  await page.getByRole('button', { name: /Test/ }).first().click()
  const profile = page.getByRole('dialog', { name: '编辑资料' })
  await profile.locator('input[type=file]').setInputFiles('public/icon-192.png')
  const crop = page.getByRole('dialog', { name: '裁剪头像' })
  await crop.waitFor()
  await page.goBack()
  await crop.waitFor({ state: 'hidden' })
  assert.ok(await profile.isVisible())
  await page.goBack()
  await profile.waitFor({ state: 'hidden' })
  assert.equal(page.url(), url + '/me')
})

test('点击关闭菜品详情后只需返回一次就到首页', async (t) => {
  const page = await openDishFromHome(t)
  await button(page, '关闭').click()
  await page.waitForFunction(() => !history.state?.__goeatOverlay)
  await page.goBack()
  await page.waitForURL('**/home')
})

test('返回关闭新建饭局，留在首页', async (t) => {
  const page = await openPage(t, '/home')
  await button(page, '新建饭局').click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await page.goBack()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(page.url(), url + '/home')
})

test('返回取消放弃草稿后，菜品表单仍有返回保护', async (t) => {
  const page = await openPage(t, '/dishes')
  await button(page, '添加').click()
  await page.getByText('手动添加').click()
  const name = page.locator('#dish-name')
  await name.fill('保留草稿')
  const discard = page.getByRole('button', { name: '放弃草稿', exact: true })
  await page.goBack()
  await discard.waitFor()
  await page.goBack()
  await discard.waitFor({ state: 'detached' })
  assert.equal(await name.inputValue(), '保留草稿')
  await page.goBack()
  await discard.click()
  await page.getByRole('dialog').first().waitFor({ state: 'hidden' })
  await page.waitForFunction(() => !history.state?.__goeatOverlay)
  assert.equal(page.url(), url + '/dishes')
})

test('确认删除饭局后停留在饭局列表', async (t) => {
  const id = randomUUID()
  db.prepare(`INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
    VALUES(?,date('now','+8 hours'),unixepoch()+3600,'breakfast',unixepoch()-60,'ordering')`).run(id)
  const page = await openPage(t, '/meals/' + id)
  await page.route(/\/meals\?_rsc=/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 450))
    await route.continue()
  })
  await button(page, '删除饭局').click()
  await page.getByRole('dialog').getByRole('button', { name: '删除饭局' }).click()
  await page.waitForURL('**/meals')
  await button(page, '新建饭局').click()
  await page.getByRole('dialog').waitFor()
  await page.goBack()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(page.url(), url + '/meals')
})

async function checkFirstPoster(t: TestContext, mode: 'grid' | 'list') {
  const page = await openPage(t, '/dishes')
  if (mode === 'list') {
    await page.context().addCookies([{ name: 'goeat_dishes_view', value: mode, url }])
    await page.reload()
  } else {
    await page.setViewportSize({ width: 390, height: 844 })
  }
  const container = mode === 'grid' ? '.dish-grid' : '.mf-row-dish'
  const cover = page.locator(container + ' button img[src*="howtocook-"]').first()
  const src = await cover.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    return img.currentSrc
  })
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/(thumbnails\/\w+-poster|recipes\/\w+)\.webp$/, async (route) => {
    await pending
    await route.continue()
  })
  const dialog = page.getByRole('dialog')
  try {
    await cover.click()
    await dialog.waitFor()
    await dialog.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished))
    })
    const preview = dialog.locator('img[alt=""]').first()
    assert.equal(await preview.evaluate((img: HTMLImageElement) =>
      img.naturalWidth > 0 && img.currentSrc === img.src && img.checkVisibility()
        ? img.currentSrc
        : null,
    ), src)
  } finally {
    release()
  }
  await page.waitForFunction(() => {
    const image = document.querySelector<HTMLImageElement>('[role="dialog"] img[src^="/recipes/"]')
    return image && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1'
  })
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
}

for (const mode of ['grid', 'list'] as const) {
  test(`菜品库首次打开图解先显示卡片封面，再显示长图（${mode}）`, (t) =>
    checkFirstPoster(t, mode),
  )
}

test('AI 关闭时仍可手动录入，移除链接入口', async (t) => {
  const page = await openPage(t, '/dishes')
  await button(page, '添加').click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByText(/暂未开启/)
    .first()
    .waitFor()
  assert.equal(await dialog.getByText(/链接导入/).count(), 0)
  await dialog.getByText('手动添加').click()
  await page.locator('#dish-name').fill('浏览器手动菜')
  await button(page, '关闭').click()
  await button(page, '取消').click()
  assert.equal(await page.locator('#dish-name').inputValue(), '浏览器手动菜')
  await page.locator('#dish-name').press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(
    db.prepare('SELECT id FROM dishes WHERE name=?').get('浏览器手动菜'),
  )
})

test('菜名生成与截图共用文本模型，封面独立调用，失败可重试，确认后才保存', async (t) => {
  const covers: { model: string; prompt: string }[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  t.after(() => release())
  const calls: {
    model: string
    messages: { content: string | { image_url: { url: string } }[] }[]
  }[] = []
  const model = createServer(async (req, res) => {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) body += chunk
    const call = JSON.parse(body)
    if (req.url === '/cover/images/generations') {
      assert.equal(req.headers.authorization, 'Bearer sample-cover-key')
      covers.push(call)
      await gate
      const data = await sharp({
        create: { width: 240, height: 180, channels: 3, background: '#674421' },
      })
        .png()
        .toBuffer()
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ data: [{ b64_json: data.toString('base64') }] }))
      return
    }
    assert.equal(req.headers.authorization, 'Bearer sample-text-key')
    calls.push(call)
    const recipe = {
      name: '测试豆腐',
      description: '清淡',
      ingredients: [{ name: '豆腐', amount: 300, unit: '克' }],
      steps: [{ title: '切块', content: '豆腐切块。' }],
      additions: Array.isArray(call.messages[1].content)
        ? ['补全豆腐用量']
        : [],
    }
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: calls.length === 1 ? '{}' : JSON.stringify(recipe),
            },
          },
        ],
      }),
    )
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const address = model.address()
  assert.ok(address && typeof address !== 'string')
  t.after(() => {
    model.close()
    db.exec("DELETE FROM settings WHERE key LIKE 'llm.%'")
  })
  for (const [key, value] of Object.entries({
    baseUrl: 'http://127.0.0.1:' + address.port,
    model: 'text',
    encryptedApiKey: encryptApiKey(
      'text',
      'http://127.0.0.1:' + address.port,
      'sample-text-key',
    ),
    'image.provider': 'compatible',
    'image.model': 'gemini-nano-banana-3',
    'image.baseUrl': 'http://127.0.0.1:' + address.port + '/cover',
    'image.encryptedApiKey': encryptApiKey(
      'image',
      'http://127.0.0.1:' + address.port + '/cover',
      'sample-cover-key',
    ),
    'image.allowPrivateNetwork': '1',
    'image.enabled': '1',
    allowPrivateNetwork: '1',
    enabled: '1',
    visionEnabled: '1',
  })) {
    db.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').run(
      'llm.' + key,
      value,
    )
  }
  const page = await openPage(t, '/dishes')
  await page.setViewportSize({ width: 375, height: 750 })
  await button(page, '添加').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('菜名生成').click()
  const name = dialog.getByPlaceholder(/输入菜名/)
  await name.fill('测试豆腐')
  await button(page, '生成菜谱').click()
  await dialog.getByText(/未得到可用菜谱/).waitFor()
  assert.equal(await name.inputValue(), '测试豆腐')
  await button(page, '生成菜谱').click()
  await dialog.getByText(/AI 草稿/).waitFor()
  assert.equal(covers.length, 0)
  assert.equal(calls[1].model, 'text')
  assert.equal(typeof calls[1].messages[1].content, 'string')
  assert.equal(
    db.prepare("SELECT id FROM dishes WHERE name='测试豆腐'").get(),
    undefined,
  )
  await page.locator('#dish-name').fill('编辑后的豆腐')
  await dialog.getByRole('button', { name: '添加', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(
    db
      .prepare(
        "SELECT id FROM dishes WHERE name='编辑后的豆腐' AND recipe_card IS NOT NULL",
      )
      .get(),
  )
  const progress = page.getByRole('progressbar', { name: '正在生成封面' })
  await progress.waitFor()
  assert.equal(await progress.getAttribute('aria-valuenow'), null)
  const samples = await progress.evaluate((track) => {
    const fill = track.firstElementChild!
    const animation = fill.getAnimations()[0]
    animation.pause()
    return [0, 3, 10, 20, 30, 60, 90].map((seconds) => {
      animation.currentTime = seconds * 1000
      return new DOMMatrix(getComputedStyle(fill).transform).a
    })
  })
  assert.deepEqual(samples, [0.05, 0.25, 0.55, 0.75, 0.86, 0.95, 0.95])
  await button(page, '切换为列表').click()
  await progress.waitFor()
  await button(page, '切换为网格').click()
  await progress.waitFor()
  const startedAt = db
    .prepare('SELECT started_at FROM dish_cover_jobs')
    .pluck()
    .get() as number
  await page.clock.setFixedTime(new Date((startedAt + 10) * 1000))
  await page.reload()
  await progress.waitFor()
  await page.waitForFunction(() => {
    const fill = document.querySelector('[role=progressbar] > span')
    return fill && new DOMMatrix(getComputedStyle(fill).transform).a >= 0.55
  })
  release()
  const complete = page.getByRole('progressbar', { name: '封面已生成' })
  await complete.waitFor()
  await complete.waitFor({ state: 'hidden' })
  await page.getByRole('img', { name: '编辑后的豆腐' }).first().waitFor()
  assert.equal(covers.length, 1)
  assert.equal(covers[0].model, 'gemini-nano-banana-3')
  assert.match(covers[0].prompt, /编辑后的豆腐/)
  await button(page, '添加').click()
  await dialog.getByText('截图识别').click()
  const png = await sharp({
    create: { width: 100, height: 160, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer()
  await dialog.locator('input[type=file]').setInputFiles(
    ['a', 'b'].map((name) => ({
      name: name + '.png',
      mimeType: 'image/png',
      buffer: png,
    })),
  )
  await dialog.getByText(/2\/6/).waitFor()
  await dialog.getByText('裁剪为封面').first().click()
  await page
    .getByRole('dialog', { name: '裁剪为封面' })
    .getByRole('button', { name: '保存' })
    .click()
  await dialog.getByText('已选为封面').waitFor()
  await button(page, '识别菜谱').click()
  await dialog.getByText('补全豆腐用量').waitFor()
  assert.equal(calls[2].model, 'text')
  const parts = calls[2].messages[1].content
  assert.ok(Array.isArray(parts))
  assert.equal(parts.length, 3)
  assert.match(parts[1].image_url.url, /^data:image\/jpeg;base64,/)
  assert.equal(await page.locator('#dish-name').inputValue(), '测试豆腐')
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    true,
  )
  await page.locator('#dish-name').fill('编辑后的豆腐')
  await dialog.getByRole('button', { name: '添加', exact: true }).click()
  await dialog.getByText(/已有同名菜品/).waitFor()
  await button(page, '保留两道菜').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(
    db
      .prepare(
        "SELECT id FROM dishes WHERE name='编辑后的豆腐' AND image_path IS NOT NULL",
      )
      .all().length,
    2,
  )
  assert.equal(covers.length, 1)
})

test('AI 设置独立保存文本和生图供应商，切换地址时清空输入的密钥', async (t) => {
  t.after(() => {
    db.exec("DELETE FROM settings WHERE key LIKE 'llm.%'")
  })
  const page = await openPage(t, '/admin')
  await page.setViewportSize({ width: 375, height: 800 })
  const text = page.getByRole('form', { name: '文本模型' })
  const image = page.getByRole('form', { name: '生图模型' })
  await page.locator('summary:visible').filter({ hasText: '文本模型' }).click()
  await text.getByRole('switch', { name: '启用文本模型' }).click()
  await text.getByLabel('API Key').fill('fake-text-secret')
  await text.getByRole('button', { name: '保存设置' }).click()
  await text.getByText('已保存', { exact: true }).waitFor()
  await page.locator('summary:visible').filter({ hasText: '生图模型' }).click()
  assert.equal(await image.getByLabel('服务商').inputValue(), 'gemini')
  await image.getByRole('switch', { name: '自动生成封面' }).click()
  await image.getByLabel('API Key').fill('fake-image-secret')
  await image.getByRole('button', { name: '保存设置' }).click()
  await image.getByText('已保存', { exact: true }).waitFor()
  const value = (key: string) =>
    (
      db
        .prepare('SELECT value FROM settings WHERE key=?')
        .get('llm.' + key) as { value: string }
    ).value
  assert.equal(value('provider'), 'deepseek')
  assert.equal(value('image.provider'), 'gemini')
  assert.equal(
    db
      .prepare(
        "SELECT 1 FROM settings WHERE key IN ('llm.apiKey','llm.image.apiKey')",
      )
      .get(),
    undefined,
  )
  assert.equal(
    decryptApiKey('text', value('baseUrl'), value('encryptedApiKey')),
    'fake-text-secret',
  )
  assert.equal(
    decryptApiKey(
      'image',
      value('image.baseUrl'),
      value('image.encryptedApiKey'),
    ),
    'fake-image-secret',
  )
  assert.equal(value('image.model'), 'gemini-nano-banana-3')
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  )
  await page.reload()
  assert.doesNotMatch(await page.content(), /fake-(text|image)-secret/)
  await page.locator('summary:visible').filter({ hasText: '文本模型' }).click()
  await text.getByLabel('API Key').fill('unsubmitted')
  await text.getByLabel('服务商').selectOption('compatible')
  assert.equal(await text.getByLabel('API Key').inputValue(), '')
  await text.getByLabel('Base URL').fill('https://custom.example/v1')
  await text.getByLabel('模型名称').fill('custom-text')
  await text.getByRole('switch', { name: '启用文本模型' }).click()
  await text.getByRole('button', { name: '保存设置' }).click()
  await text.getByText('已保存', { exact: true }).waitFor()
  assert.equal(value('encryptedApiKey'), '')
  assert.equal(value('enabled'), '0')
  assert.equal(value('image.enabled'), '1')
  assert.equal(
    decryptApiKey(
      'image',
      value('image.baseUrl'),
      value('image.encryptedApiKey'),
    ),
    'fake-image-secret',
  )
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

async function checkWidth(page: Page, region: Locator) {
  await region.waitFor()
  assert.ok(
    await region.evaluate((el) =>
      document.documentElement.scrollWidth <= innerWidth &&
      el.scrollWidth <= el.clientWidth &&
      el.getBoundingClientRect().right <= innerWidth,
    ),
    '页面或组件出现横向溢出 ' + region,
  )
}

test('家庭招牌菜跳转后自动填写搜索框并仅显示匹配菜品', async (t) => {
  db.exec(`
    INSERT INTO dishes(id,name) VALUES('signature','招牌豆花');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
    VALUES('signatureMeal',date('now','+8 hours'),unixepoch(),'dinner',unixepoch(),'done');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
    VALUES('signatureOrder','signatureMeal','signature','u');
  `)
  const page = await openPage(t, '/wall')
  await page.getByRole('link', { name: /招牌豆花/ }).click()
  await page.waitForURL('**/dishes?q=*')
  assert.equal(new URL(page.url()).searchParams.get('q'), '招牌豆花')
  assert.equal(await page.getByRole('searchbox').inputValue(), '招牌豆花')
  const names = page.locator('.dish-grid h3')
  await names.filter({ hasText: '招牌豆花' }).waitFor()
  assert.deepEqual(await names.allTextContents(), ['招牌豆花'])
  await page.route('**/api/dishes/page', (route) => route.fulfill({ status: 503 }))
  await page.getByRole('searchbox').fill('其他菜')
  await button(page, '加载失败，重试').waitFor()
  assert.equal(await names.count(), 0)
})

for (const lang of ['zh', 'en']) {
  test(`360px 饭局卡片、工具栏、新建和编辑弹窗无横向溢出（${lang}）`, async (t) => {
    const zh = lang === 'zh'
    const id = 'mobile-' + lang
    db.prepare('INSERT INTO dishes(id,name) VALUES(?,?)').run(id, id)
    db.prepare(`INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES(?,date('now','+8 hours'),unixepoch()+3600,'breakfast',unixepoch()-60,'ordering')`).run(id)
    const page = await browser.newPage({
      baseURL: url,
      viewport: { width: 375, height: 812 },
      colorScheme: 'dark',
      locale: zh ? 'zh-CN' : 'en-US',
      serviceWorkers: 'block',
    })
    t.after(() => page.close())
    page.setDefaultTimeout(10000)
    if (zh) {
      await page.goto('/login')
      await page.screenshot({ path: '/tmp/w1b-login-dark.png' })
    }
    await page.context().addCookies([
      { name: 'goeat_session', value: session, url },
      { name: 'lang', value: lang, url },
    ])
    const sync = page.waitForRequest(/\/api\/sync\?/)
    await page.goto('/meals')
    await sync
    if (zh) await page.screenshot({ path: '/tmp/w1b-meals-dark.png' })
    await page.setViewportSize({ width: 360, height: 812 })
    const card = page.locator(`a[href="/meals/${id}"]:visible`)
    await card.getByText(zh ? '点菜已截止' : 'Ordering closed').waitFor()
    await checkWidth(page, card)
    await button(page, zh ? '新建饭局' : 'New meal').click()
    const dialog = page.getByRole('dialog')
    await checkWidth(page, dialog)
    if (!zh) {
      await page.screenshot({ path: '/tmp/w1b-create-meal-mobile.png', animations: 'disabled' })
    }
    await page.setViewportSize({ width: 360, height: 400 })
    assert.ok(await dialog.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return el.scrollTop > 0 && el.clientHeight <= innerHeight * 0.9
    }))
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 360, height: 812 })
    await card.click()
    await checkWidth(page, page.locator('.meal-toolbar'))
    await page.goto('/dishes?q=' + id)
    await page.locator('.dish-grid h3').filter({ hasText: id }).click()
    await button(page, zh ? '编辑菜品' : 'Edit dish').click()
    await button(page, zh ? '图文菜谱' : 'Recipe card').click()
    await dialog.getByLabel(zh ? '食材 1' : 'Ingredient 1', { exact: true }).waitFor()
    await button(page, zh ? '删除' : 'Delete').click()
    await button(page, zh ? '再点一次确认删除' : 'Tap again to delete').waitFor()
    await checkWidth(page, dialog)
  })
}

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

test('注册漏填口令时保留密码，补填后提交期间禁用数字键盘', async (t) => {
  db.exec("INSERT INTO settings(key,value) VALUES('joinCode','family')")
  t.after(() => {
    db.exec("DELETE FROM settings WHERE key='joinCode'; DELETE FROM users WHERE name='注册测试'")
  })
  const page = await browser.newPage({ baseURL: url, locale: 'zh-CN', serviceWorkers: 'block' })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  let submissions = 0
  const release = Promise.withResolvers<void>()
  await page.route('**/login', async (route) => {
    if (route.request().method() === 'POST') {
      submissions++
      await release.promise
    }
    await route.continue()
  })
  try {
    await page.goto('/login')
    await button(page, '注册').click()
    await page.getByLabel('昵称').fill('注册测试')
    for (const key of '123456') await button(page, key).click()
    await page.getByText('注册口令不正确').waitFor()
    assert.equal(submissions, 0)
    const code = page.locator('#register-join-code')
    await code.fill('family')
    await code.press('Enter')
    await page.locator('.pin-pad button:disabled').first().waitFor()
    assert.equal(await page.locator('.pin-pad button:enabled').count(), 0)
  } finally {
    release.resolve()
  }
  await page.waitForURL('**/home')
  assert.equal(submissions, 1)
})

test('令牌支持回车创建，复制失败提示手动操作，吊销需在抽屉确认', async (t) => {
  const page = await openPage(t, '/me')
  await page.getByRole('link', { name: '开放 API' }).click()
  const name = page.getByRole('textbox', { name: '令牌名称' })
  await name.fill('浏览器测试')
  await name.press('Enter')
  const revoke = button(page, '吊销')
  await revoke.waitFor()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => false
  })
  await button(page, '复制').click()
  await page.getByRole('region', { name: '消息提示' }).getByText('复制失败，请手动复制').waitFor()
  assert.equal(await page.locator('textarea').count(), 0)
  await revoke.click()
  const dialog = page.getByRole('dialog', { name: '吊销' })
  await dialog.getByText(/吊销「浏览器测试」/).waitFor()
  await dialog.getByRole('button', { name: '取消' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await revoke.click()
  await dialog.getByRole('button', { name: '吊销' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await revoke.waitFor({ state: 'hidden' })
  await page.reload()
  assert.equal(await revoke.count(), 0)
})

test('编辑资料保存后弹出全局 Toast 提示并支持手动关闭', async (t) => {
  const page = await openPage(t, '/me')
  await page.getByRole('button', { name: /Test/ }).first().click()
  const profile = page.getByRole('dialog', { name: '编辑资料' })
  await profile.getByLabel('昵称').press('Enter')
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
      VALUES('shopping-dish','炒菜','食材：土豆 500 克、大蒜二十瓣、盐少许、腐竹 1 根');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
      VALUES('so1','shop1','shopping-dish','u'), ('so2','shop2','shopping-dish','u')`)
  const page = await openPage(t, '/meals/shop1/shopping')
  await page.setViewportSize({ width: 375, height: 812 })
  const other = await openPage(t, '/meals/shop2/shopping')
  const progress = (value: string) =>
    page.getByText('已买 ' + value + ' 项').filter({ visible: true }).waitFor()
  await progress('0 / 3')
  await page.getByText('约 2 头').filter({ visible: true }).waitFor()
  await page.getByText('500 克').filter({ visible: true }).waitFor()
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await button(page, '管理 腐竹').click()
  await button(page, '设为家庭常备品').waitFor()
  await page.goBack()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(page.url(), url + '/meals/shop1/shopping')
  await button(page, '管理 腐竹').click()
  await button(page, '设为家庭常备品').click()
  await progress('0 / 2')
  await other.getByText('已买 0 / 2 项').filter({ visible: true }).waitFor()
  await page.locator('summary:visible').filter({ hasText: '常备品' }).click()
  await button(page, '加入待购 盐').click()
  await progress('0 / 3')
  await page.getByRole('checkbox', { name: /盐/ }).click()
  await progress('1 / 3')
  await page
    .locator('[aria-busy="false"]')
    .filter({ hasText: '腐竹' })
    .first()
    .waitFor()
  await page.reload()
  await progress('1 / 3')
  await other.reload()
  await other.getByText('已买 0 / 2 项').filter({ visible: true }).waitFor()
  await other.locator('summary:visible').filter({ hasText: '常备品' }).click()
  await button(other, '管理 腐竹').click()
  await button(other, '取消家庭常备品').click()
  await progress('1 / 4')
})

test('手机首页直达点菜，别名搜索可跨分类，截止后可重新开放并保留菜单', async (t) => {
  db.exec(`
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
    VALUES('ux',date('now','+8 hours'),unixepoch()+3600,'dinner',unixepoch()+600,'ordering');
  `)
  const page = await openPage(t, '/home')
  await page.setViewportSize({ width: 390, height: 844 })
  const entry = page.locator('.family-banner a[href^="/meals/ux"]:visible')
  await entry.waitFor()
  await entry.click()
  const search = page.getByRole('searchbox', { name: '搜索菜名、食材或标签' })
  await search.waitFor()
  const cards = page.locator('.dish-grid .order-add')
  const fourth = await page.locator('.dish-grid > div').nth(3).boundingBox()
  const nav = await page.locator('.kitchen-header nav').boundingBox()
  assert.ok(fourth && nav && fourth.y + fourth.height <= nav.y)
  assert.ok((await cards.first().boundingBox())!.height >= 44)
  await button(page, '收藏').click()
  await search.fill('番茄炒蛋')
  await button(page, '在全部菜品中搜索').click()
  assert.equal(await search.inputValue(), '番茄炒蛋')
  await button(page, '点这道 西红柿炒鸡蛋').click()
  await page.locator('.order-jump').click()
  const other = await openPage(t, '/meals/ux')
  await button(page, '西红柿炒鸡蛋 · 口味备注').click()
  await button(page, '少辣').click()
  await button(page, '保存').click()
  await page.getByRole('dialog').getByText('Test（少辣）').waitFor()
  await other.locator('#who').getByText('Test（少辣）').waitFor()
  await page.getByRole('dialog').getByText('截止并开做').click()
  const reopen = page.getByRole('button', { name: /重新开放点菜/ })
  await reopen.waitFor()
  await page.getByText('Test（少辣）').first().waitFor()
  assert.equal(await button(page, '西红柿炒鸡蛋 · 口味备注').count(), 0)
  await reopen.click()
  await search.waitFor()
  await page.locator('.order-jump').getByText('西红柿炒鸡蛋').waitFor()
  await page.goto('/home')
  await entry.getByText('查看菜单').waitFor()
  await entry.click()
  await page.waitForURL('**/meals/ux#who')
  await page.locator('#who').getByText('西红柿炒鸡蛋').waitFor()
})

test('过期饭局补开后实际可点菜，窄屏与桌面无横向溢出', async (t) => {
  db.exec(`
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
    VALUES('late',date('now','+8 hours'),unixepoch()+1800,'lunch',unixepoch()-60,'cooking');
  `)
  const page = await openPage(t, '/meals/late')
  await page.getByRole('button', { name: /重新开放点菜/ }).click()
  await page.getByRole('searchbox').waitFor()
  const remaining = db
    .prepare("SELECT order_deadline-unixepoch() FROM meals WHERE id='late'")
    .pluck()
    .get() as number
  assert.ok(remaining > 870 && remaining <= 900)
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 812 })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
  }
  await button(page, '点这道 西红柿炒鸡蛋').click()
  await page.locator('#who').getByText('西红柿炒鸡蛋').waitFor()
})

test('普通成员没有补开入口，英文图册输入和清空后保留无障碍名称', async (t) => {
  db.exec(`
    INSERT INTO users(id,name,password_hash) VALUES('guest','Guest','x');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
    VALUES('private',date('now','+8 hours'),unixepoch()+3600,'lunch',unixepoch()-60,'cooking');
  `)
  const { signSession } = await import('../lib/auth/session')
  const token = await signSession({
    userId: 'guest',
    name: 'Guest',
    isAdmin: false,
  })
  const page = await browser.newPage({
    baseURL: url,
    viewport: { width: 320, height: 760 },
  })
  t.after(() => page.close())
  page.setDefaultTimeout(10000)
  await page.context().addCookies([
    { name: 'goeat_session', value: token, url },
    { name: 'lang', value: 'en', url },
  ])
  await page.goto('/meals/private')
  await page.getByText('Ordering ended').waitFor()
  assert.equal(
    await page.getByRole('button', { name: /Reopen orders/ }).count(),
    0,
  )
  await page.goto('/cookbook')
  const search = page.getByRole('searchbox', {
    name: 'Search by dish, ingredient or tag',
  })
  await search.fill('番茄炒蛋')
  await page.getByText('西红柿炒鸡蛋', { exact: true }).waitFor()
  assert.equal(await search.inputValue(), '番茄炒蛋')
  await button(page, 'Clear search').click()
  assert.equal(await search.inputValue(), '')
})

test('冰箱快录栏在窄屏保持满宽，多项补货仅在栏内横滑', async (t) => {
  db.exec(`
    INSERT INTO settings(key,value) VALUES
      ('llm.enabled','1'),('llm.visionEnabled','1');
  `)
  t.after(() => {
    db.exec(`
      DELETE FROM settings WHERE key IN ('llm.enabled','llm.visionEnabled');
      DELETE FROM pantry_items WHERE id LIKE 'layout-%';
    `)
  })
  const page = await openPage(t, '/pantry')
  const input = page.getByRole('textbox', { name: /一句话快录/ })
  const fitsViewport = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  await page.getByText('冰箱还是空的').waitFor()
  for (const width of [360, 375]) {
    await page.setViewportSize({ width, height: 812 })
    const field = await input.boundingBox()
    const scan = await button(page, '拍照识菜').boundingBox()
    const add = await button(page, '入库').boundingBox()
    assert.ok(field && scan && add)
    assert.ok(field.width >= width - 80 && field.height <= 56)
    assert.ok(field.y + field.height <= scan.y && scan.y === add.y)
    assert.ok(scan.x + scan.width < add.x)
    assert.ok(await fitsViewport())
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({ path: `/tmp/pantry-empty-${colorScheme}.png` })
  }
  await input.fill('鸡蛋\n'.repeat(8))
  assert.equal(await input.evaluate((el) => el.clientHeight), 128)

  db.exec(`
    INSERT INTO pantry_items(id,name,quantity,unit,location) VALUES
      ('layout-1','鸡蛋',8,'个','fridge'),
      ('layout-2','牛奶',2,'盒','fridge'),
      ('layout-3','虾仁',1,'袋','freezer'),
      ('layout-4','西红柿',0,'个','fridge'),
      ('layout-5','胡萝卜',0,'根','fridge'),
      ('layout-6','大白菜',0,'棵','fridge'),
      ('layout-7','土豆',0,'个','pantry'),
      ('layout-8','青椒',0,'个','fridge');
  `)
  await page.reload()
  const rail = page.locator('.mf-rail').filter({ hasText: '西红柿' })
  assert.ok(await rail.evaluate((el) => el.scrollWidth > el.clientWidth))
  assert.ok(await fitsViewport())
  await page.screenshot({ path: '/tmp/pantry-restock-dark.png' })
})

test('冰箱批量清理保留正常库存，分区和全部清空需确认', async (t) => {
  db.exec(`
    INSERT INTO pantry_items(id,name,quantity,unit,location,expires_on) VALUES
      ('clear-1','牛奶',1,'盒','fridge','2000-01-01'),
      ('clear-2','虾仁',0,'袋','freezer',NULL),
      ('clear-3','鸡蛋',2,'个','fridge',NULL),
      ('clear-4','大米',1,'袋','pantry',NULL),
      ('clear-5','馒头',1,'个','freezer',NULL);
  `)
  t.after(() => { db.exec("DELETE FROM pantry_items WHERE id LIKE 'clear-%'") })
  const page = await openPage(t, '/pantry')
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setViewportSize({ width: 375, height: 812 })
  const trigger = button(page, '清理库存')
  const dialog = page.getByRole('dialog', { name: '清理库存' })
  const rows = page.locator('main .mf-row')
  const checkWidth = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth))
  }

  // 延迟弹窗模块，验证等待期间库存列表不会被路由加载画面替换。
  const blocked = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/_next/static/chunks/*.js*', async (route) => {
    const response = await route.fetch()
    if ((await response.text()).includes('pantry.clearConfirmAll')) {
      blocked.resolve()
      await release.promise
    }
    await route.fulfill({ response })
  })
  // 保持步进请求在途，确保弹窗使用本地数量，清理必须等待请求完成。
  const adjustment = Promise.withResolvers<void>()
  t.after(() => adjustment.resolve())
  await page.route('**/api/pantry/adjust', async (route) => {
    await adjustment.promise
    await route.continue()
  })
  await button(page, '馒头 减少库存').click()
  try {
    await trigger.click()
    await Promise.race([
      blocked.promise,
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('未拦截清理弹窗')), 5000).unref()
      }),
    ])
    await page.waitForTimeout(350)
    assert.ok(await rows.getByText('鸡蛋', { exact: true }).isVisible())
    assert.equal(await dialog.count(), 0)
  } finally {
    release.resolve()
  }
  const stale = button(page, '清理已过期和已用完（3 样）')
  await stale.waitFor()
  await checkWidth()
  await dialog.evaluate((node) => Promise.all(node.getAnimations().map((a) => a.finished)))
  await page.screenshot({ path: '/tmp/pantry-clear-dialog-mobile.png' })
  await stale.click()
  adjustment.resolve()
  await dialog.waitFor({ state: 'hidden' })
  await rows.getByText('牛奶').waitFor({ state: 'detached' })
  assert.equal(await rows.count(), 2)
  for (const name of ['鸡蛋', '大米'])
    assert.ok(await rows.getByText(name, { exact: true }).isVisible())

  await trigger.click()
  await dialog.waitFor()
  assert.ok(await button(page, '冷冻 · 0').isDisabled())
  assert.ok(await button(page, '暂无已过期或已用完的食材').isDisabled())
  await button(page, '冷藏 · 1').click()
  await button(page, '清空所选分区（1 样）').click()
  await dialog.getByText('确认永久删除冷藏的库存（1 样）？').waitFor()
  await checkWidth()
  await page.locator('.mf-toast').waitFor({ state: 'hidden' })
  await page.screenshot({ path: '/tmp/pantry-clear-confirm-mobile.png' })
  await button(page, '返回').click()
  assert.equal(await rows.count(), 2)
  await button(page, '清空所选分区（1 样）').click()
  await button(page, '确认删除（1 样）').click()
  await dialog.waitFor({ state: 'hidden' })
  await rows.getByText('鸡蛋').waitFor({ state: 'detached' })
  assert.ok(await rows.getByText('大米').isVisible())

  await trigger.click()
  await button(page, '清空全部库存（共 1 样）').click()
  await dialog.getByText('确认永久删除全部 1 样库存？').waitFor()
  assert.equal(await rows.count(), 1)
  await button(page, '确认删除（1 样）').click()
  await page.getByText('冰箱还是空的').waitFor()
  assert.equal(await trigger.count(), 0)
  assert.deepEqual(errors, [])
})

test('冰箱首次加载编辑框保留列表，计件可加减，其余可改量或用完', async (t) => {
  db.exec(`
    INSERT INTO pantry_items(id,name,quantity,unit,location) VALUES
      ('p-tofu','北豆腐',247,'克','fridge'),
      ('p-cabbage','大白菜',1,'棵','fridge'),
      ('p-egg','鸡蛋',3,'个','fridge'),
      ('p-milk','牛奶',250,'毫升','fridge'),
      ('p-vanilla','香草精',2,'滴','pantry');
  `)
  t.after(() => { db.exec("DELETE FROM pantry_items WHERE id LIKE 'p-%'") })
  const page = await openPage(t, '/pantry')
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  const row = (name: string) =>
    page.getByRole('main').locator('.mf-row').filter({ has: page.getByText(name, { exact: true }) })
  const title = page.getByRole('heading', { name: '家里库存' })
  await title.waitFor()
  await page.screenshot({ path: '/tmp/pantry-new-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 375, height: 920 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: '/tmp/pantry-new-mobile.png' })

  // 生产构建按内容生成文件名，通过表单专属字段定位异步模块。
  const blocked = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/_next/static/chunks/*.js*', async (route) => {
    const response = await route.fetch()
    if ((await response.text()).includes('pantry-qty')) {
      blocked.resolve()
      await release.promise
    }
    await route.fulfill({ response })
  })
  const dialog = page.getByRole('dialog', { name: '编辑食材' })
  try {
    await button(page, '北豆腐').click()
    await Promise.race([
      blocked.promise,
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('未拦截编辑表单')), 5000).unref()
      }),
    ])
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(100)
      assert.ok(await title.isVisible())
      assert.ok(await row('北豆腐').isVisible())
      assert.equal(await dialog.count(), 0)
    }
  } finally {
    release.resolve()
  }
  await dialog.waitFor()
  const quantity = dialog.locator('#pantry-qty')
  await quantity.fill('1.2')
  await quantity.press('End')
  await quantity.press('.')
  assert.equal(await quantity.inputValue(), '1.2')
  await dialog.getByRole('button', { name: '删除' }).click()
  const deletion = page.getByRole('dialog', { name: '删除' })
  await deletion.getByText('从库存里删除「北豆腐」？').waitFor()
  await deletion.getByRole('button', { name: '取消' }).click()
  await deletion.waitFor({ state: 'hidden' })
  assert.equal(await quantity.inputValue(), '1.2')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await button(page, '入库').isDisabled())
  const search = page.getByRole('searchbox', { name: '搜索食材' })
  await search.fill('北豆腐')
  await row('牛奶').waitFor({ state: 'hidden' })
  await button(page, '清空搜索').click()
  assert.equal(await search.inputValue(), '')
  await row('牛奶').waitFor()
  for (const [name, amount] of [
    ['北豆腐', '247 克'], ['牛奶', '250 毫升'], ['香草精', '2 滴'],
    ['鸡蛋', '3 个'], ['大白菜', '1 棵'],
  ]) {
    const entry = row(name)
    assert.equal((await entry.innerText()).split(amount).length, 2)
    const count = name === '鸡蛋' || name === '大白菜'
    for (const action of ['减少库存', '增加库存'])
      assert.equal(await entry.getByRole('button', { name: name + ' ' + action }).count(), count ? 1 : 0)
    assert.equal(await entry.getByRole('button', { name: '标记已用完' }).count(), count ? 0 : 1)
    await entry.getByRole('button', { name: amount }).click()
    await dialog.waitFor()
    assert.equal(await dialog.locator('#pantry-name').inputValue(), name)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  await button(page, '鸡蛋 减少库存').click()
  await row('鸡蛋').getByText('2 个').waitFor()
  await row('北豆腐').getByRole('button', { name: '标记已用完' }).click()
  await row('北豆腐').getByText('已用完').waitFor()
  await button(page, '添加食材').click()
  await page.getByRole('dialog').waitFor()
  assert.deepEqual(errors, [])
})

test('分批入库保留未买项，买齐后完成饭局只扣减一次', async (t) => {
  db.exec(`
    INSERT OR REPLACE INTO settings(key,value) VALUES('shoppingEnabled','1');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES('stock','2030-01-02',unixepoch()+600,'lunch',unixepoch(),'cooking');
    INSERT INTO dishes(id,name,instructions)
      VALUES('stockDish','炒时蔬','食材：冬瓜 500 克、芦笋 200 克');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
      VALUES('stockOrder','stock','stockDish','u');
  `)
  const page = await openPage(t, '/meals/stock/shopping')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('checkbox', { name: /冬瓜/ }).click()
  await button(page, '已买项入冰箱 (1)').click()
  const other = await openPage(t, '/meals/stock/shopping')
  await button(other, '已买项入冰箱 (1)').click()
  await other.getByRole('dialog').getByText('冬瓜').waitFor()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('冬瓜').waitFor()
  assert.equal(await dialog.getByText('芦笋').count(), 0)
  await button(page, '确认入冰箱（1 样）').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('checkbox', { name: /冬瓜.*已入冰箱/ }).waitFor()
  const quantity = () => db.prepare("SELECT quantity FROM pantry_items WHERE name='冬瓜'").pluck().get()
  assert.equal(quantity(), 500)
  await button(other, '确认入冰箱（1 样）').click()
  await other.getByText('清单或库存已变化，请重新打开入库预览。').first().waitFor()
  assert.equal(quantity(), 500)
  await button(page, '买齐并入冰箱').click()
  await dialog.getByText('芦笋').waitFor()
  assert.equal(await dialog.getByText('冬瓜').count(), 0)
  await button(page, '确认入冰箱（1 样）').click()
  await dialog.waitFor({ state: 'hidden' })
  await page.reload()
  await page.getByRole('checkbox', { name: /芦笋.*已入冰箱/ }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^已买项入冰箱/ }).count(), 0)
  assert.equal(quantity(), 500)
  await page.goto('/meals/stock')
  await button(page, '这顿吃完了').click()
  await button(page, '更新库存并完成（2 样）').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(quantity(), 0)
  assert.equal(db.prepare("SELECT status FROM meals WHERE id='stock'").pluck().get(), 'done')
})

test('他端取消点菜后，重新点同一道菜不会恢复旧备注草稿', async (t) => {
  db.exec(`
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES('draft','2030-01-01',unixepoch()+3600,'lunch',unixepoch()+600,'ordering');
    INSERT INTO dishes(id,name) VALUES('draftDish','备注测试菜');
    INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('draftOrder','draft','draftDish','u');
  `)
  const page = await openPage(t, '/meals/draft')
  const edit = button(page, '备注测试菜 · 口味备注')
  await edit.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('旧草稿')
  db.exec("DELETE FROM orders WHERE id='draftOrder'")
  await dialog.waitFor({ state: 'hidden' })
  await edit.waitFor({ state: 'hidden' })
  db.exec("INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('newOrder','draft','draftDish','u')")
  await edit.waitFor()
  assert.equal(await dialog.count(), 0)
  await edit.click()
  assert.equal(await dialog.getByRole('textbox').inputValue(), '')
})

test('入库预览可修改自然单位建议，非法数量阻止提交，微量调料默认跳过', async (t) => {
  db.exec(`
    INSERT OR REPLACE INTO settings(key,value) VALUES('shoppingEnabled','1');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES('purchase','2030-01-03',unixepoch()+600,'lunch',unixepoch(),'cooking');
    INSERT INTO dishes(id,name,instructions)
      VALUES('purchaseDish','家常菜','食材：大白菜 300 克、北豆腐 250 克、牛奶 250 毫升、香草精 2 滴、五花肉 500 克');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
      VALUES('purchaseOrder','purchase','purchaseDish','u');
  `)
  const page = await openPage(t, '/meals/purchase/shopping')
  await page.setViewportSize({ width: 375, height: 920 })
  await button(page, '买齐并入冰箱').click()
  const dialog = page.getByRole('dialog')
  const quantity = dialog.getByLabel('大白菜 数量')
  assert.equal(await quantity.inputValue(), '1')
  assert.equal(await dialog.getByLabel('大白菜 单位').inputValue(), '棵')
  assert.equal(await dialog.getByLabel('香草精 数量').inputValue(), '')
  assert.ok(await dialog.getByLabel('香草精 数量').isDisabled())
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= innerWidth))
  await page.waitForTimeout(350)
  await page.screenshot({ path: '/tmp/shopping-sync-mobile.png' })
  const confirm = button(page, '确认入冰箱（4 样）')
  await quantity.fill('-1')
  await dialog.getByRole('alert').waitFor()
  assert.ok(await confirm.isDisabled())
  await quantity.fill('2')
  await confirm.click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(db.prepare("SELECT quantity,unit FROM pantry_items WHERE name='大白菜'").get(),
    { quantity: 2, unit: '棵' })
})

test('香辛料分批入库默认选中，买齐禁用复制，移回待购提示库存不变', async (t) => {
  db.exec(`
    INSERT OR REPLACE INTO settings(key,value) VALUES('shoppingEnabled','1');
    INSERT INTO meals(id,date,dining_time,meal_type,order_deadline,status)
      VALUES('ginger','2030-01-03',unixepoch()+600,'lunch',unixepoch(),'cooking');
    INSERT INTO dishes(id,name,instructions)
      VALUES('gingerDish','姜丝炒肉','食材：生姜 8 片、里脊肉 300 克、青椒 2 个');
    INSERT INTO orders(id,meal_id,dish_id,user_id)
      VALUES('gingerOrder','ginger','gingerDish','u');
  `)
  const page = await openPage(t, '/meals/ginger/shopping')
  await page.setViewportSize({ width: 375, height: 960 })
  const dialog = page.getByRole('dialog')
  const ginger = page.getByRole('checkbox', { name: /生姜/ })
  await button(page, '买齐并入冰箱').click()
  const choice = dialog.getByRole('checkbox', { name: '生姜' })
  assert.equal(await choice.isChecked(), false)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await ginger.click()
  const syncOne = button(page, '已买项入冰箱 (1)')
  await syncOne.click()
  assert.ok(await choice.isChecked())
  await button(page, '确认入冰箱（1 样）').click()
  await dialog.waitFor({ state: 'hidden' })
  const badge = ginger.getByText('已入冰箱', { exact: true })
  await badge.waitFor()
  assert.ok(await badge.evaluate((el) => {
    for (let node: Element | null = el; node; node = node.parentElement) {
      if (getComputedStyle(node).textDecorationLine.includes('line-through')) return false
    }
    return parseFloat(getComputedStyle(el).borderRadius) > 0
  }))
  const stock = () => db.prepare("SELECT quantity,unit FROM pantry_items WHERE name='生姜'").get()
  assert.deepEqual(stock(), { quantity: 1, unit: '块' })
  await page.getByRole('checkbox', { name: /青椒/ }).click()
  await syncOne.waitFor()
  await page.locator('.mf-toast').waitFor({ state: 'hidden' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: '/tmp/polish-shopping-mobile.png', fullPage: true })
  await page.getByRole('checkbox', { name: /里脊肉/ }).click()
  await page.getByRole('button', { name: '已买项入冰箱 (2)', disabled: false }).waitFor()
  assert.ok(await button(page, '复制待购').isDisabled())
  await ginger.click()
  await page.locator('.mf-toast').getByText('已移回待购；冰箱库存不会自动扣减。').waitFor()
  await badge.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '复制待购', disabled: false }).waitFor()
  assert.deepEqual(stock(), { quantity: 1, unit: '块' })
})
