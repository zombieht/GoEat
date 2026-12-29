'use server'

import { redirect } from 'next/navigation'
import { db } from '@/lib/db/client'
import { users } from '@/lib/db/schema'
import { and, eq, sql } from 'drizzle-orm'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import { createSession, clearSession } from '@/lib/auth/session'
import { getCurrentUser, isSetupNeeded, getUserByName } from '@/lib/auth/user'
import { getSettings, setSetting } from '@/lib/settings'
import { tick } from '@/lib/scheduler'
import { seedDefaultSchedules } from '@/lib/seed'
import { getT } from '@/lib/i18n/server'
import {
  JOIN_CODE_KEY,
  loginRetryAfter,
  recordLoginFailure,
  clearLoginFailures,
} from '@/lib/auth/rate-limit'

export type ActionResult = { ok: true } | { ok: false; error: string }

const isPin = (v: string) => typeof v === 'string' && /^\d{6}$/.test(v)

/** 首启：创建管理员 + 家庭名 + 默认规则 */
export async function setupAdmin(input: {
  familyName: string
  name: string
  pin: string
}): Promise<ActionResult> {
  const t = await getT()
  if (!isSetupNeeded()) return { ok: false, error: t('err.alreadySetup') }

  const name = input.name.trim()
  if (!name) return { ok: false, error: t('err.nameRequired') }
  if (name.length > 12) return { ok: false, error: t('err.nameTooLong') }
  if (!isPin(input.pin)) return { ok: false, error: t('err.pin6') }

  const familyName = input.familyName.trim().slice(0, 20) || '我家'
  const passwordHash = await hashPassword(input.pin)
  // 哈希计算期间不持有写锁。取得写锁后再次检查，避免两个首启请求同时成功。
  const user = db.transaction(
    (tx) => {
      if (!isSetupNeeded()) return null
      const admin = tx
        .insert(users)
        .values({ name, passwordHash, isAdmin: true })
        .returning()
        .get()
      setSetting('familyName', familyName)
      setSetting('registrationOpen', '1')
      seedDefaultSchedules()
      return admin
    },
    { behavior: 'immediate' },
  )
  if (!user) return { ok: false, error: t('err.alreadySetup') }
  tick()

  await createSession({
    userId: user.id,
    name: user.name,
    isAdmin: user.isAdmin,
    sv: user.sessionVersion,
  })
  redirect('/home')
}

/** 注册新成员 */
export async function register(input: {
  name: string
  pin: string
  joinCode?: string
}): Promise<ActionResult> {
  const t = await getT()
  if (isSetupNeeded()) redirect('/setup')

  const settings = getSettings()
  if (!settings.registrationOpen)
    return { ok: false, error: t('err.regClosed') }
  if (settings.joinCode) {
    const wait = loginRetryAfter(JOIN_CODE_KEY)
    if (wait > 0)
      return { ok: false, error: t('err.tooManyAttempts', { s: wait }) }
    if (settings.joinCode !== (input.joinCode || '').trim()) {
      recordLoginFailure(JOIN_CODE_KEY)
      return { ok: false, error: t('err.badJoinCode') }
    }
    clearLoginFailures(JOIN_CODE_KEY)
  }

  const name = input.name.trim()
  if (!name) return { ok: false, error: t('err.nameRequired') }
  if (name.length > 12) return { ok: false, error: t('err.nameTooLong') }
  if (!isPin(input.pin)) return { ok: false, error: t('err.pin6') }
  if (getUserByName(name)) return { ok: false, error: t('err.nameTaken') }

  const passwordHash = await hashPassword(input.pin)
  const user = db
    .insert(users)
    .values({ name, passwordHash, isAdmin: false })
    .returning()
    .get()

  await createSession({
    userId: user.id,
    name: user.name,
    isAdmin: user.isAdmin,
    sv: user.sessionVersion,
  })
  redirect('/home')
}

/** 登录 */
export async function login(input: {
  name: string
  pin: string
}): Promise<ActionResult> {
  const t = await getT()
  if (isSetupNeeded()) redirect('/setup')

  const name = input.name.trim()
  const wait = loginRetryAfter(name)
  if (wait > 0)
    return { ok: false, error: t('err.tooManyAttempts', { s: wait }) }

  const user = getUserByName(name)
  const valid = user
    ? await verifyPassword(input.pin, user.passwordHash)
    : false
  if (!user || !valid) {
    if (user) recordLoginFailure(user.name)
    return { ok: false, error: t('err.badCredentials') }
  }
  clearLoginFailures(name)

  await createSession({
    userId: user.id,
    name: user.name,
    isAdmin: user.isAdmin,
    sv: user.sessionVersion,
  })
  redirect('/home')
}

export async function logout(): Promise<void> {
  await clearSession()
  redirect('/login')
}

/** 修改密码 */
export async function changePassword(input: {
  oldPin: string
  newPin: string
}): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }

  if (!isPin(input.newPin)) return { ok: false, error: t('err.pin6') }
  const wait = loginRetryAfter(me.name)
  if (wait > 0)
    return { ok: false, error: t('err.tooManyAttempts', { s: wait }) }
  const valid = await verifyPassword(input.oldPin, me.passwordHash)
  if (!valid) {
    recordLoginFailure(me.name)
    return { ok: false, error: t('err.oldPinWrong') }
  }

  const passwordHash = await hashPassword(input.newPin)
  // 哈希计算期间若已被重置密码或变更权限，旧会话不能覆盖新密码。
  const user = db
    .update(users)
    .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(
      and(eq(users.id, me.id), eq(users.sessionVersion, me.sessionVersion)),
    )
    .returning()
    .get()
  if (!user) return { ok: false, error: t('err.loginRequired') }

  clearLoginFailures(me.name)
  await createSession({
    userId: user.id,
    name: user.name,
    isAdmin: user.isAdmin,
    sv: user.sessionVersion,
  })
  return { ok: true }
}
