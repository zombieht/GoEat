import { sql } from 'drizzle-orm'

// 只通知菜品库。任务续租不会改变显示状态，无需刷新页面。
export const bumpCoverRevision = sql`
  INSERT INTO sync_clock(scope, revision) VALUES ('covers', 1)
  ON CONFLICT(scope) DO UPDATE SET revision = revision + 1
`
