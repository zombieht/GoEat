import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { tick } from '@/lib/scheduler'
import { CRON_SECRET } from '@/lib/env'

const expected = Buffer.from(CRON_SECRET)

// 推荐 POST 并使用 Authorization: Bearer <CRON_SECRET>，避免密钥出现在访问日志中。
// 保留旧版 NAS 定时任务使用的 GET 和 ?secret= 参数。
export async function POST(req: Request) {
  const bearer = req.headers.get('authorization')?.match(/^Bearer +(.+)$/i)
  const provided = Buffer.from(
    bearer?.[1] ?? new URL(req.url).searchParams.get('secret') ?? '',
  )
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }
  const result = tick()
  return NextResponse.json({ ok: true, ...result })
}

export { POST as GET }
