import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // AGENTS.md 由项目自行维护。
  agentRules: false,
  // 单容器自部署：输出独立运行包，Docker 只需拷贝 standalone
  output: process.env.GOEAT_STANDALONE === '1' ? 'standalone' : undefined,
  // better-sqlite3 / sharp 是原生模块，标记为外部依赖避免被打包
  serverExternalPackages: ['better-sqlite3', 'node-cron', 'sharp'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, must-revalidate' }],
      },
      {
        source: '/thumbnails/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
      {
        source: '/kitchen/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
      {
        source: '/:file(logo\\.webp|favicon-32\\.png|apple-icon\\.png|icon-192\\.png|icon-512\\.png)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
      },
    ]
  },
  experimental: {
    agentUpgrade: false,
    // 完整预取的标签页短时复用，动态详情页仍按需获取。
    staleTimes: { static: 30 },
    // 菜品/头像图片通过 Server Action 上传，放宽请求体上限
    serverActions: { bodySizeLimit: '12mb' },
  },
}

export default nextConfig
