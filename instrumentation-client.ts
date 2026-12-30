import { markClientNavigation } from '@/lib/client/overlay-history'

// Next.js 官方客户端路由启动钩子：用于在慢网下区分异步路由跳转与普通弹窗关闭。
export function onRouterTransitionStart(
  url: string,
  navigationType: 'push' | 'replace' | 'traverse',
) {
  if (
    navigationType !== 'traverse' &&
    new URL(url, location.href).href !== location.href
  ) {
    markClientNavigation()
  }
}
