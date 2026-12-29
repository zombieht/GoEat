import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, beforeEach, mock } from 'node:test'
import { hashSync } from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import sharp from 'sharp'
import { mealSchedules, users, type User } from '../lib/db/schema'
import { en, zh } from '../lib/i18n/dictionaries'

// 只替换 Next 请求上下文和缓存失效操作，使用真实的签名、密码校验和临时 SQLite 库。
const dir = mkdtempSync(join(tmpdir(), 'goeat-auth-'))
const previous = process.env
process.env = { ...previous, DATA_DIR: dir, COOKIE_SECURE: 'false' }
const load = createRequire(import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier === 'server-only'
        ? 'next/dist/compiled/server-only/empty.js'
        : specifier,
      context,
    )
  },
})
const cookies = new Map<string, string>()
mock.method(load('next/headers'), 'cookies', async () => ({
  get: (key: string) => ({ value: cookies.get(key) }),
  set: (key: string, value: string) => cookies.set(key, value),
  delete: (key: string) => cookies.delete(key),
}))
mock.method(load('next/cache'), 'revalidatePath', () => {})

const { db } = load('../lib/db/client') as typeof import('../lib/db/client')
const auth = load('../lib/actions/auth') as typeof import('../lib/actions/auth')
const admin = load(
  '../lib/actions/admin',
) as typeof import('../lib/actions/admin')
const { updateProfile } = load(
  '../lib/actions/profile',
) as typeof import('../lib/actions/profile')
const { getCurrentUser, getUserById, listMembers } = load(
  '../lib/auth/user',
) as typeof import('../lib/auth/user')
const { signSession, getSession, SESSION_COOKIE } = load(
  '../lib/auth/session',
) as typeof import('../lib/auth/session')
const { setSetting } = load(
  '../lib/settings',
) as typeof import('../lib/settings')
const limits = load(
  '../lib/auth/rate-limit',
) as typeof import('../lib/auth/rate-limit')
const { recordLoginFailure, loginRetryAfter, clearLoginFailures } = limits

migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') })
after(() => {
  mock.restoreAll()
  hooks.deregister()
  db.$client.close()
  process.env = previous
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  cookies.clear()
  clearLoginFailures(limits.JOIN_CODE_KEY)
  for (const user of listMembers()) clearLoginFailures(user.name)
  db.$client.exec(
    'DELETE FROM users; DELETE FROM settings; DELETE FROM meal_schedules',
  )
})

const pin = '123456'
const passwordHash = hashSync(pin, 4)
function member(name: string, isAdmin = false) {
  return db
    .insert(users)
    .values({ name, passwordHash, isAdmin })
    .returning()
    .get()
}

async function asUser(user: User) {
  const token = await signSession({
    userId: user.id,
    name: user.name,
    isAdmin: user.isAdmin,
    sv: user.sessionVersion,
  })
  cookies.set(SESSION_COOKIE, token)
  return token
}

function fail(name: string, count = 5) {
  for (let i = 0; i < count; i++) recordLoginFailure(name)
}

test('两个并发首启请求只能创建一个管理员', async () => {
  const attempts = await Promise.allSettled(
    ['小王', '小李'].map((name) =>
      auth.setupAdmin({ familyName: '我家', name, pin }),
    ),
  )
  const results = attempts.filter((r) => r.status === 'fulfilled')
  assert.deepEqual(
    results.map((r) => r.value),
    [{ ok: false, error: zh['err.alreadySetup'] }],
  )
  const redirected = attempts.find((r) => r.status === 'rejected')
  assert.match(String(redirected?.reason), /NEXT_REDIRECT/)
  assert.equal(listMembers().length, 1)
  assert.equal((await getCurrentUser())?.isAdmin, true)
  assert.equal((await getSession())?.sv, 0)
})

test('未知账号不累计失败，超出容量时仍保留真实账号锁定', async () => {
  const user = member('Alice')
  for (let i = 0; i < 5; i++) {
    await auth.login({ name: user.name, pin: '654321' })
    await auth.login({ name: '未知成员', pin })
  }
  assert.equal(loginRetryAfter('未知成员'), 0)
  assert.ok(loginRetryAfter(user.name) > 0)
  for (let i = 0; i < 1100; i++) recordLoginFailure('member-' + i)
  assert.ok(loginRetryAfter(' ALICE ') > 0)
  const result = await auth.login({ name: user.name, pin })
  assert.ok(!result.ok && result.error.includes('秒'))
  for (let i = 0; i < 1100; i++) clearLoginFailures('member-' + i)
})

test('所有记录都在锁定期时仍能限制新账号，过期记录优先淘汰', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const names = Array.from({ length: 1001 }, (_, i) => 'locked-' + i)
  t.after(() => {
    for (const name of names) clearLoginFailures(name)
  })
  fail(names[0])
  t.mock.timers.tick(10_000)
  for (const name of names.slice(1)) fail(name)
  assert.equal(loginRetryAfter(names[0]), 20)
  assert.equal(loginRetryAfter(names[1000]), 30)
  t.mock.timers.tick(20_000)
  fail(names[0], 1)
  assert.equal(loginRetryAfter(names[0]), 60)
  t.mock.timers.tick(10_000)
  fail(names[1], 1)
  assert.equal(loginRetryAfter(names[1]), 60)
  fail(names[2], 1)
  assert.equal(loginRetryAfter(names[2]), 0)
})

test('加入码在不同注册名间共享退避，真实同名成员登录不影响加入码', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const user = member('join-code')
  setSetting('joinCode', 'open')
  const signup = (joinCode: string, name = '新成员') =>
    auth.register({ name, pin, joinCode })
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(await signup('wrong', String(i)), {
      ok: false,
      error: zh['err.badJoinCode'],
    })
  }
  await assert.rejects(auth.login({ name: user.name, pin }), /NEXT_REDIRECT/)
  assert.equal(loginRetryAfter(limits.JOIN_CODE_KEY), 30)
  assert.equal((await signup('open')).ok, false)
  t.mock.timers.tick(30_000)
  await signup('wrong')
  assert.equal(loginRetryAfter(limits.JOIN_CODE_KEY), 60)
  t.mock.timers.tick(60_000)
  await assert.rejects(signup('open'), /NEXT_REDIRECT/)
  assert.equal((await getSession())?.sv, 0)
  assert.equal((await getCurrentUser())?.name, '新成员')
  await signup('wrong')
  assert.equal(loginRetryAfter(limits.JOIN_CODE_KEY), 0)
})

test('旧会话只兼容版本 0，改密清空失败记录并仅保留当前设备', async () => {
  const user = member('小周')
  const old = await asUser(user)
  const legacy = await signSession({
    userId: user.id,
    name: user.name,
    isAdmin: false,
  })
  cookies.clear()
  cookies.set('gancook_session', legacy)
  assert.equal((await getCurrentUser())?.id, user.id)
  fail(user.name, 4)
  assert.deepEqual(
    await auth.changePassword({ oldPin: pin, newPin: '000123' }),
    { ok: true },
  )
  assert.equal((await getSession())?.sv, 1)
  assert.equal((await getCurrentUser())?.sessionVersion, 1)
  assert.equal(cookies.has('gancook_session'), false)
  recordLoginFailure(user.name)
  assert.equal(loginRetryAfter(user.name), 0)
  for (const token of [legacy, old]) {
    cookies.set(SESSION_COOKIE, token)
    assert.equal(await getCurrentUser(), null)
  }
  await assert.rejects(
    auth.login({ name: user.name, pin: '000123' }),
    /NEXT_REDIRECT/,
  )
  assert.equal((await getSession())?.sv, 1)
})

test('重置密码拒绝未登录、普通成员、本人、未知成员和非 6 位数字', async () => {
  const owner = member('管理员', true)
  const target = member('成员')
  const reset = admin.resetMemberPin
  assert.deepEqual(await reset(target.id, pin), {
    ok: false,
    error: zh['err.loginRequired'],
  })
  await asUser(target)
  assert.deepEqual(await reset(owner.id, pin), {
    ok: false,
    error: zh['err.adminRequired'],
  })
  await asUser(owner)
  assert.deepEqual(await reset(owner.id, pin), {
    ok: false,
    error: zh['err.cantResetSelf'],
  })
  assert.deepEqual(await reset('missing', pin), {
    ok: false,
    error: zh['err.memberNotFound'],
  })
  for (const invalid of [
    '',
    '12345',
    '1234567',
    '12345a',
    '１２３４５６',
    ' 12345',
  ]) {
    assert.deepEqual(await reset(target.id, invalid), {
      ok: false,
      error: zh['err.pin6'],
    })
  }
  assert.deepEqual(getUserById(target.id), target)
  assert.deepEqual(getUserById(owner.id), owner)
})

test('管理员重置密码解除目标成员的锁定，旧会话和旧密码立即失效', async () => {
  const owner = member('管理员', true)
  const target = member('成员')
  const old = await asUser(target)
  fail(target.name)
  await asUser(owner)
  assert.deepEqual(await admin.resetMemberPin(target.id, '012345'), {
    ok: true,
  })
  assert.equal((await getCurrentUser())?.id, owner.id)
  assert.equal(loginRetryAfter(target.name), 0)
  cookies.set(SESSION_COOKIE, old)
  assert.equal(await getCurrentUser(), null)
  assert.deepEqual(await auth.login({ name: target.name, pin }), {
    ok: false,
    error: zh['err.badCredentials'],
  })
  await assert.rejects(
    auth.login({ name: target.name, pin: '012345' }),
    /NEXT_REDIRECT/,
  )
  assert.equal((await getCurrentUser())?.sessionVersion, 1)
})

test('管理员权限变化撤销旧会话，自己不能降权，已降权的旧会话不能管理成员', async () => {
  const owner = member('管理员', true)
  const target = member('其他管理员', true)
  const old = await asUser(target)
  const ownerToken = await asUser(owner)
  assert.deepEqual(await admin.setMemberAdmin(owner.id, false), {
    ok: false,
    error: zh['err.cantDemoteSelf'],
  })
  assert.deepEqual(await admin.setMemberAdmin(target.id, false), { ok: true })
  cookies.set(SESSION_COOKIE, old)
  assert.equal(await getCurrentUser(), null)
  assert.deepEqual(await admin.removeMember(owner.id), {
    ok: false,
    error: zh['err.loginRequired'],
  })
  await assert.rejects(auth.login({ name: target.name, pin }), /NEXT_REDIRECT/)
  assert.equal((await getCurrentUser())?.isAdmin, false)
  const demoted = cookies.get(SESSION_COOKIE)!
  cookies.set(SESSION_COOKIE, ownerToken)
  assert.deepEqual(await admin.setMemberAdmin(target.id, true), { ok: true })
  assert.equal(getUserById(target.id)?.sessionVersion, 2)
  cookies.set(SESSION_COOKIE, demoted)
  assert.equal(await getCurrentUser(), null)
})

test('自动饭局名称使用当前语言，时间校验拒绝越界值，星期去重', async () => {
  await asUser(member('管理员', true))
  cookies.set('lang', 'en')
  const created = await admin.createSchedule()
  assert.ok(created.ok)
  const read = () =>
    db
      .select()
      .from(mealSchedules)
      .where(eq(mealSchedules.id, created.id))
      .get()!
  const row = read()
  assert.equal(row.name, en['schedule.defaultName'])
  for (const diningTime of ['99:99', '24:00', '00:60', '8:30']) {
    assert.deepEqual(
      await admin.updateSchedule(row.id, { ...row, diningTime }),
      {
        ok: false,
        error: en['err.timeFmt'],
      },
    )
  }
  assert.deepEqual(read(), row)
  for (const diningTime of ['00:00', '23:59']) {
    assert.deepEqual(
      await admin.updateSchedule(row.id, {
        ...row,
        diningTime,
        weekdays: [1, 1, 0, 6, 0],
      }),
      { ok: true },
    )
    assert.deepEqual(read().weekdays, [1, 0, 6])
    assert.equal(read().diningTime, diningTime)
  }
})

test('资料保存失败只清理新头像，成功后清理旧头像，移除成员后清理剩余文件', async () => {
  const owner = member('管理员', true)
  const target = member('成员')
  await asUser(owner)
  await admin.resetMemberPin(target.id, '111222')
  await asUser(getUserById(target.id)!)
  const avatarDir = join(dir, 'uploads', 'avatars')
  const image = await sharp({
    create: { width: 2, height: 2, channels: 3, background: 'green' },
  })
    .png()
    .toBuffer()
  const form = new FormData()
  form.set('name', '新昵称')
  form.set(
    'avatar',
    new File([new Uint8Array(image)], 'avatar.png', { type: 'image/png' }),
  )

  assert.deepEqual(await updateProfile(form), { ok: true })
  const first = readdirSync(avatarDir)
  assert.equal(first.length, 1)
  assert.equal((await getSession())?.sv, 1)
  assert.equal((await getCurrentUser())?.name, '新昵称')

  db.$client.exec(`CREATE TRIGGER fail_avatar BEFORE UPDATE ON users
    BEGIN SELECT RAISE(ABORT, '模拟写入失败'); END`)
  try {
    assert.deepEqual(await updateProfile(form), {
      ok: false,
      error: zh['err.saveFailed'],
    })
    assert.deepEqual(readdirSync(avatarDir), first)
    assert.equal(getUserById(target.id)?.avatarPath, 'avatars/' + first[0])
  } finally {
    db.$client.exec('DROP TRIGGER fail_avatar')
  }

  assert.deepEqual(await updateProfile(form), { ok: true })
  assert.notDeepEqual(readdirSync(avatarDir), first)
  assert.equal(readdirSync(avatarDir).length, 1)
  await asUser(owner)
  assert.deepEqual(await admin.removeMember(target.id), { ok: true })
  assert.equal(getUserById(target.id), undefined)
  assert.deepEqual(readdirSync(avatarDir), [])
})

test('中英文词条完全对应', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
})
