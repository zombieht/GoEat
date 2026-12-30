import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { tick } from '@/lib/scheduler'
import { CRON_SECRET } from '@/lib/env'

const expected = Buffer.from(CRON_SECRET)

let failures = 0
let resetAt = 0

// 推荐 POST 并使用 Authorization: Bearer <CRON_SECRET>，避免密钥出现在访问日志中。
// 保留旧版 NAS 定时任务使用的 GET 和 ?secret= 参数。
export async function POST(req: Request) {
  const now = Date.now()
  if (now >= resetAt) failures = 0
  if (failures >= 10) {
    return NextResponse.json(
      { error: 'too many requests' },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.ceil((resetAt - now) / 1000)) },
      },
    )
  }
  const query =
    process.env.CRON_ALLOW_QUERY_SECRET !== '0'
      ? new URL(req.url).searchParams.get('secret')
      : null
  const bearer = req.headers.get('authorization')?.match(/^Bearer +(.+)$/i)
  const provided = Buffer.from(bearer?.[1] ?? query ?? '')
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    if (!failures) resetAt = now + 60_000
    failures++
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  failures = 0
  const result = tick()
  return NextResponse.json({ ok: true, ...result })
}

export { POST as GET }
