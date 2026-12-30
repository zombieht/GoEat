/** 优先使用浏览器的来源元数据，旧客户端按反代对外协议和主机校验。 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site')
  if (site !== null) return site === 'same-origin' || site === 'none'

  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin || !host || /[\s,/@?#\\]/.test(host)) return false
  try {
    const protocol =
      req.headers.get('x-forwarded-proto') ??
      new URL(req.url).protocol.slice(0, -1)
    if (protocol !== 'https' && protocol !== 'http') return false
    return origin === new URL(`${protocol}://${host}`).origin
  } catch {
    return false
  }
}
