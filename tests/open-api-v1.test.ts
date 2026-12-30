import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, mock, test } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

const load = createRequire(import.meta.url)

let cleanup: (() => Promise<void>) | undefined
let mealRoute: typeof import('../app/api/v1/meals/[id]/route')
let shoppingRoute: typeof import('../app/api/v1/meals/[id]/shopping/route')
let adminToken = ''
let memberToken = ''
let mealId = ''
let dishId = ''
let secondToken = ''

const started = Promise.withResolvers<void>()
const release = Promise.withResolvers<void>()
export async function smartRecommend() {
  started.resolve()
  await release.promise
  return { picks: [] }
}

function authReq(url: string, token: string, method = 'GET', body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
}

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-api-v1-'))
  process.env.DATA_DIR = dir
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@/lib/recommend/service')
        return { shortCircuit: true, url: import.meta.url }
      return nextResolve(
        specifier === 'server-only'
          ? 'next/dist/compiled/server-only/empty.js'
          : specifier,
        context,
      )
    },
  })
  const revalidateMock = mock.method(
    load('next/cache'),
    'revalidatePath',
    () => {},
  )

  const { db } = await import('../lib/db/client')
  migrate(db, { migrationsFolder: 'drizzle' })
  const { dishes, meals, orders, users } = await import('../lib/db/schema')
  const { issueToken } = await import('../lib/api/tokens')
  const { setSetting } = await import('../lib/settings')

  const admin = db
    .insert(users)
    .values({ name: '管理员', passwordHash: 'hash', isAdmin: true })
    .returning()
    .get()
  const member = db
    .insert(users)
    .values({ name: '成员', passwordHash: 'hash', isAdmin: false })
    .returning()
    .get()
  adminToken = issueToken(admin.id, 'admin-test').token
  memberToken = issueToken(member.id, 'member-test').token

  secondToken = issueToken(member.id, 'member-second').token
  const dish = db
    .insert(dishes)
    .values({
      name: '西红柿炒蛋',
      instructions: '## 食材\n- 西红柿 2 个\n- 鸡蛋 3 个\n- 盐 适量\n## 步骤\n1. 下锅翻炒',
      tags: ['家常'],
      createdBy: admin.id,
    })
    .returning()
    .get()

  const now = Math.floor(Date.now() / 1000)
  const meal = db
    .insert(meals)
    .values({
      title: '周六晚饭',
      mealType: 'dinner',
      date: '2026-12-29',
      diningTime: now + 7200,
      orderDeadline: now + 3600,
      status: 'ordering',
      createdBy: admin.id,
    })
    .returning()
    .get()
  mealId = meal.id
  dishId = dish.id
  db.insert(orders)
    .values({ mealId, dishId: dish.id, userId: admin.id, quantity: 1 })
    .run()
  setSetting('shoppingEnabled', '1')

  mealRoute = await import('../app/api/v1/meals/[id]/route')
  shoppingRoute = await import('../app/api/v1/meals/[id]/shopping/route')

  cleanup = async () => {
    revalidateMock.mock.restore()
    db.$client.close()
    hooks.deregister()
    await rm(dir, { recursive: true, force: true })
  }
})

after(() => cleanup?.())

test('单道与批量点菜清洗备注，仅更新本人，省略保留、空白清空', async () => {
  const orders = await import('../app/api/v1/meals/[id]/orders/route')
  const url = `http://localhost/api/v1/meals/${mealId}`
  const ctx = { params: Promise.resolve({ id: mealId }) }
  const post = (body: unknown) =>
    orders.POST(authReq(url + '/orders', memberToken, 'POST', body), ctx)
  const notes = async () => {
    const response = await mealRoute.GET(authReq(url, memberToken), ctx)
    const people = (await response.json()).data.dishes[0].orders
    return Object.fromEntries(people.map((p: { userName: string; note: string | null }) =>
      [p.userName, p.note]))
  }
  assert.deepEqual((await (await post({ dishId, note: ' 少盐\n  少油 ' })).json()).data, { quantity: 1 })
  assert.deepEqual(await notes(), { 管理员: null, 成员: '少盐 少油' })
  for (const note of [42, '长'.repeat(51)]) {
    const invalid = await post({ dishIds: [dishId], note })
    assert.equal(invalid.status, 400)
    assert.equal((await invalid.json()).error.code, 'noteInvalid')
  }
  await post({ dishId })
  assert.deepEqual(await notes(), { 管理员: null, 成员: '少盐 少油' })
  await post({ dishIds: [dishId], note: '清淡' })
  assert.deepEqual(await notes(), { 管理员: null, 成员: '清淡' })
  await post({ dishId, note: '  ' })
  assert.deepEqual(await notes(), { 管理员: null, 成员: null })
  await post({ dishId, quantity: 0 })
  assert.deepEqual(await notes(), { 管理员: null })
})

test('同一成员的不同令牌不能并发推荐，完成后可重试', async () => {
  const route = await import('../app/api/v1/meals/[id]/recommend/route')
  const request = (token: string) => route.POST(
    authReq(`http://localhost/api/v1/meals/${mealId}/recommend`, token, 'POST', {}),
    { params: Promise.resolve({ id: mealId }) },
  )
  const first = request(memberToken)
  await started.promise
  try {
    const busy = await request(secondToken)
    assert.equal(busy.status, 429)
    assert.equal((await busy.json()).error.code, 'recommendBusy')
  } finally {
    release.resolve()
  }
  assert.equal((await first).status, 200)
  assert.equal((await request(memberToken)).status, 200)
})

test('历史饭局拒绝非法页大小，超过 50 条时用游标翻页', async () => {
  const { GET } = await import('../app/api/v1/meals/route')
  const get = (query: string) => GET(
    authReq('http://localhost/api/v1/meals?status=history&' + query, adminToken),
    { params: Promise.resolve({}) },
  )
  for (const value of ['', '0', '-1', '1.5', 'abc', 'Infinity']) {
    const res = await get('limit=' + value)
    assert.equal(res.status, 400)
    assert.equal((await res.json()).error.code, 'limitInvalid')
  }
  const { db } = await import('../lib/db/client')
  const { meals, orders, users } = await import('../lib/db/schema')
  const userId = db.select().from(users).get()!.id
  for (let i = 0; i < 51; i++) {
    const id = 'history-' + i
    db.insert(meals).values({
      id, date: '2026-12-20', mealType: 'dinner', status: 'done',
      diningTime: 1000, orderDeadline: 900, createdBy: userId,
    }).run()
    db.insert(orders).values({ mealId: id, dishId, userId, quantity: 1 }).run()
  }
  const page = await (await get('limit=101&before=1001:history')).json()
  assert.equal(page.data.length, 50)
  assert.equal(page.hasMore, true)
  assert.equal(page.nextBefore, '1000:' + page.data[49].id)
  const last = await (await get('before=' + page.nextBefore)).json()
  assert.equal(last.data.length, 1)
  assert.equal(last.nextBefore, null)
  assert.equal(last.hasMore, false)
})

test('PATCH /api/v1/meals/:id 支持认领掌勺、状态流转与权限校验', async () => {
  // 普通成员未认领掌勺时不能修改饭局状态
  const denied = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, memberToken, 'PATCH', {
      status: 'cooking',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).error.code, 'cookOrAdmin')

  // 普通成员在同一请求中认领掌勺并切到做饭中
  const claimAndCook = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, memberToken, 'PATCH', {
      cook: 'me',
      status: 'cooking',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(claimAndCook.status, 200)
  const body = (await claimAndCook.json()).data
  assert.equal(body.status, 'cooking')
  assert.equal(body.cook.name, '成员')

  // 掌勺人可以重新开点
  const reopen = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, memberToken, 'PATCH', {
      status: 'ordering',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(reopen.status, 200)
  assert.equal((await reopen.json()).data.status, 'ordering')

  // 掌勺人可以取消自己掌勺
  const unclaim = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, memberToken, 'PATCH', {
      cook: null,
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(unclaim.status, 200)
  assert.equal((await unclaim.json()).data.cook, null)

  // 空请求体返回 400
  const emptyPatch = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, adminToken, 'PATCH', {}),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(emptyPatch.status, 400)
  assert.equal((await emptyPatch.json()).error.code, 'mealPatchInvalid')
})

test('GET/PATCH /api/v1/meals/:id/shopping 支持拉取清单、勾选、手动补充与开关校验', async () => {
  const res = await shoppingRoute.GET(
    authReq(`http://localhost/api/v1/meals/${mealId}/shopping`, memberToken),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(res.status, 200)
  const initial = (await res.json()).data
  const tomato = initial.items.find((i: { name: string }) => i.name === '西红柿')
  assert.ok(tomato)
  assert.equal(tomato.section, 'food')

  // 勾选西红柿
  const checkRes = await shoppingRoute.PATCH(
    authReq(
      `http://localhost/api/v1/meals/${mealId}/shopping`,
      memberToken,
      'PATCH',
      { action: 'checked', key: tomato.key },
    ),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(checkRes.status, 200)
  const afterCheck = (await checkRes.json()).data
  assert.equal(
    afterCheck.items.find((i: { key: string }) => i.key === tomato.key).state,
    'checked',
  )

  // 添加并删除手动项
  const addRes = await shoppingRoute.PATCH(
    authReq(
      `http://localhost/api/v1/meals/${mealId}/shopping`,
      memberToken,
      'PATCH',
      { action: 'add', label: '牛奶 2 盒' },
    ),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(addRes.status, 200)
  const added = (await addRes.json()).data.items.find(
    (i: { name: string; manual: boolean }) => i.manual && i.name === '牛奶 2 盒',
  )
  assert.ok(added)

  const delManual = await shoppingRoute.PATCH(
    authReq(
      `http://localhost/api/v1/meals/${mealId}/shopping`,
      memberToken,
      'PATCH',
      { action: 'hidden', key: added.key },
    ),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(delManual.status, 200)
  assert.equal(
    (await delManual.json()).data.items.some(
      (i: { key: string }) => i.key === added.key,
    ),
    false,
  )

  // 非法指令返回 400
  const bad = await shoppingRoute.PATCH(
    authReq(
      `http://localhost/api/v1/meals/${mealId}/shopping`,
      memberToken,
      'PATCH',
      { action: 'unknown' },
    ),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).error.code, 'shoppingActionInvalid')

  // 关闭采购清单开关返回 403
  const { setSetting } = await import('../lib/settings')
  setSetting('shoppingEnabled', '0')
  const disabled = await shoppingRoute.GET(
    authReq(`http://localhost/api/v1/meals/${mealId}/shopping`, memberToken),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(disabled.status, 403)
  assert.equal((await disabled.json()).error.code, 'shoppingDisabled')
  setSetting('shoppingEnabled', '1')

  // 已取消饭局拒绝修改掌勺和访问购物清单
  await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, adminToken, 'PATCH', {
      status: 'cancelled',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  const cookOnCancelled = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, adminToken, 'PATCH', {
      cook: 'me',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(cookOnCancelled.status, 409)
  assert.equal((await cookOnCancelled.json()).error.code, 'mealNotEditable')

  const shopOnCancelled = await shoppingRoute.GET(
    authReq(`http://localhost/api/v1/meals/${mealId}/shopping`, adminToken),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(shopOnCancelled.status, 409)
  assert.equal((await shopOnCancelled.json()).error.code, 'mealCancelled')

  const change = (status: string) =>
    mealRoute.PATCH(
      authReq(`http://localhost/api/v1/meals/${mealId}`, adminToken, 'PATCH', {
        status,
      }),
      { params: Promise.resolve({ id: mealId }) },
    )
  for (const status of ['ordering', 'cooking', 'done']) {
    assert.equal((await change(status)).status, 200)
  }
  const blocked = await change('cooking')
  assert.equal(blocked.status, 409)
  assert.equal((await blocked.json()).error.code, 'mealNotEditable')
})

test('API 令牌支持只读范围限制与过期失效', async () => {
  const { db } = await import('../lib/db/client')
  const { apiTokens, users } = await import('../lib/db/schema')
  const { issueToken } = await import('../lib/api/tokens')
  const { eq } = await import('drizzle-orm')

  const admin = db
    .select()
    .from(users)
    .where(eq(users.name, '管理员'))
    .get()!

  // 只读令牌允许 GET，但拒绝 PATCH
  const readOnly = issueToken(admin.id, 'ro-token', {
    scope: 'read',
    expiresInDays: 30,
  })
  assert.equal(readOnly.scope, 'read')
  assert.ok(readOnly.expiresAt && readOnly.expiresAt > Math.floor(Date.now() / 1000))

  const getOk = await mealRoute.GET(
    authReq(`http://localhost/api/v1/meals/${mealId}`, readOnly.token),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(getOk.status, 200)

  const patchBlocked = await mealRoute.PATCH(
    authReq(`http://localhost/api/v1/meals/${mealId}`, readOnly.token, 'PATCH', {
      status: 'done',
    }),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(patchBlocked.status, 403)
  assert.equal((await patchBlocked.json()).error.code, 'tokenReadOnly')

  const recommend = await import('../app/api/v1/meals/[id]/recommend/route')
  const denied = await recommend.POST(
    authReq('http://localhost/recommend', readOnly.token, 'POST', {}),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).error.code, 'tokenReadOnly')

  // 过期令牌直接返回 401
  const expired = issueToken(admin.id, 'expired-token', {
    scope: 'write',
    expiresInDays: 7,
  })
  db.update(apiTokens)
    .set({ expiresAt: Math.floor(Date.now() / 1000) - 10 })
    .where(eq(apiTokens.id, expired.id))
    .run()

  const expiredGet = await mealRoute.GET(
    authReq(`http://localhost/api/v1/meals/${mealId}`, expired.token),
    { params: Promise.resolve({ id: mealId }) },
  )
  assert.equal(expiredGet.status, 401)
  assert.equal((await expiredGet.json()).error.code, 'unauthorized')
})
