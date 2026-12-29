# 饭搭子 GoEat — 多阶段构建，输出单容器 standalone 运行包
# bookworm-slim (glibc) 以保证 better-sqlite3 / sharp 原生模块兼容

# ---------- 依赖 ----------
FROM node:26-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# 使用随包提供的预编译模块，避免 npm 在精简镜像里触发 node-gyp。
RUN npm ci --ignore-scripts \
    && node -e "const db = require('better-sqlite3')(':memory:'); db.exec('CREATE TABLE smoke(id INTEGER)'); db.close()"

# ---------- 构建 ----------
FROM node:26-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm test \
    && DATA_DIR=/tmp/goeat-build GOEAT_STANDALONE=1 npm run build \
    && node scripts/prepare-standalone.mjs

# ---------- 运行 ----------
FROM node:26-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    DATA_DIR=/data \
    TZ=Asia/Shanghai

# 版本号（由 CI 构建参数注入，用于「关于与更新」展示与比对）
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

# gosu 用于以 root 启动入口脚本后降权到 app（既非 root 运行，又能在挂载 docker.sock 时访问它）
RUN apt-get update && apt-get install -y --no-install-recommends gosu \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r app && useradd -r -g app app \
    && mkdir -p /data && chown app:app /data /app

# 复制时设置权限，避免在新镜像层里递归改写 /app；变动频率低的静态资源前置，提升升级时的层缓存命中率。
COPY --chown=app:app LICENSE ./LICENSE
COPY --chmod=755 docker-entrypoint.sh /app/docker-entrypoint.sh
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/drizzle ./drizzle
COPY --chown=app:app updater ./updater
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/.next/standalone ./

# 数据卷：SQLite 与上传图片
VOLUME /data
# 注意：以 root 启动入口脚本（自动生成密钥 + 处理 docker.sock 权限），随后 gosu 降权到 app 运行服务

EXPOSE 3000
HEALTHCHECK --interval=30s --start-period=30s --timeout=8s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/app/docker-entrypoint.sh"]
