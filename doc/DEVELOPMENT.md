# 开发与发布指南

[← 返回项目首页](../README.md)

## 本地构建与运行

推荐使用 Node.js 26 LTS，与 CI 和 Docker 一致。也支持 Node.js 24 LTS。使用 nvm 时，在项目根目录运行 `nvm install` 和 `nvm use` 读取 [`.nvmrc`](../.nvmrc)。切换版本后重新安装依赖。

```sh
npm ci
npm run build
npm start
```

打开 [家庭厨房](http://localhost:5173/) 或 [图解菜谱](http://localhost:5173/cookbook)。如需让同一可信内网的手机访问，请停止本机服务，改用 `npx next start -H 0.0.0.0 -p 5173`。

## 开发与测试

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm test` | 运行单元测试，包括缓存失效测试 |
| `npm run lint -- --max-warnings=0` | 提交前运行 ESLint，警告也会导致失败 |
| `npx tsc --noEmit` | 提交前检查 TypeScript 类型 |
| `npm run build` | 构建生产版本，预生成 `public/thumbnails/` 预览图，无需备份该目录 |

### 浏览器回归与封面任务恢复

安装 Google Chrome，运行 `npm run build` 后执行 `npm run test:browser`。测试使用临时数据目录和随机本机端口，结束后自动清理。覆盖菜品库网格和列表首次打开图解时的慢加载过渡、三种菜品录入方式、菜单上传、键盘焦点、头像保存、贡献墙实时刷新、点菜备注跨设备同步、购物清单常备品跨饭局同步、分批入库防重、冰箱批量清理与饭后库存扣减。模型服务和菜单上传响应由测试模拟，无需外部模型密钥。

生产构建后可用 `npm run test:cover-restart` 验证强制停服、自动恢复及故障重试，使用临时数据库和本地模拟模型，约需一分钟。

### 新增数据库迁移

热更新不会重新执行启动迁移。若开发服务器运行期间新增了 `drizzle/` 迁移，先备份数据，再重启开发服务器，或在相同的 `DATA_DIR` 下执行 `npm run db:migrate`。 使用外部主密钥时，确保与服务使用相同的 [LLM_ENCRYPTION_KEY](DEPLOY.md#ai-与推送密钥存储)。

## 本地构建与验证 Docker 镜像

在源码目录的 `docker-compose.yml` 中注释 `image:`，取消 `build: .` 的注释，然后运行 `docker compose up -d --build`。

在仓库根目录使用本机 Docker、Bash 和 Node.js 执行下面的命令。测试使用临时容器，以 `app` 用户验证目录权限、SQLite 读写、Sharp 图片转码、图册和缩略图，不挂载家庭数据目录。

```sh
docker build --pull -t goeat:ci .
bash scripts/test-image.sh goeat:ci
```

发布工作流在 Linux AMD64 和 ARM64 上分别构建并验证完整镜像（日常 CI 仅验证 `deps` 依赖阶段）。构建时从 standalone 副本移除重复的静态资源和迁移目录，最终镜像按变更频率分层复制，将 `public` 前置以提升后续升级时的层缓存命中率。原生模块按 Debian glibc 和当前架构保留。调整基础镜像或升级 Sharp、better-sqlite3 时，请一并检查[裁剪脚本](../scripts/prepare-standalone.mjs)和两个架构的运行结果。

## 发布正式版本到 GitHub Release 和 GHCR

下文用 `vX.Y.Z` 表示正式标签。请将 X、Y、Z 替换为数字，项目版本不带前缀 `v`。

[发布工作流](../.github/workflows/packages.yml) 仅在新建并推送 `v主版本.次版本.修订号` 格式的标签时发布。普通分支推送、合并 PR、修改或删除已有标签，以及 `v1.0`、`v1.0.0-beta.1` 等标签均不会发布。

1. 将 `package.json` 和 `package-lock.json` 的项目版本（包括锁文件顶层和 `packages[""]` 中的版本）同步为 `X.Y.Z`。在 [CHANGELOG.md](../CHANGELOG.md) 顶部新增与标签完全一致的二级标题，例如 `## vX.Y.Z`。用中文写本版变化和升级注意事项。标题必须位于代码块外。正文可用三级标题、列表和代码块，到下一个二级标题或文件末尾结束。
2. 运行 `node scripts/release-notes.mjs vX.Y.Z` 预览将写入 Release 的正文。标签与项目版本不一致、标题缺失、重复或正文为空时，工作流会在构建镜像前停止。
3. 在干净目录中运行 `npm ci`、`npm test`、`npm run lint -- --max-warnings=0` 和 `npm run build`。再按上面的镜像检查步骤验证最终运行环境。若 `npm ci` 提示锁文件缺少条目，请用镜像对应版本的 npm 在干净目录中运行 `npm install --package-lock-only --ignore-scripts`，检查并提交锁文件差异，再次验证。
4. 确认目标提交包含更新日志、提取脚本和工作流，推送到 `main` 并等待 CI 通过，再为该提交创建并推送未使用的版本标签。下列命令会触发正式发布，请替换示例版本号。

```sh
git tag -a vX.Y.Z -m "GoEat vX.Y.Z"
git push origin refs/tags/vX.Y.Z
```

[Actions](https://github.com/zombieht/GoEat/actions) 在 AMD64 和 ARM64 上分别构建并测试镜像，验证 Compose 启动、图册和数据库。AMD64 还会检查可选的 Docker 套接字和端口配置。升级测试使用独立数据卷启动 GHCR 上已发布的 `latest` 应用，通过仅监听本机的临时镜像仓库拉取待发布版，验证容器替换、数据保留和新版健康接口。旧版 v1.0.7 启动时沿用原有的 `/setup` 探针。两种架构都通过后，GHCR 发布版本标签、`latest` 和提交哈希标签。容器内版本号取自 Git 标签。

镜像发布成功后，Actions 从**该标签指向的提交**读取中文更新说明，附上该版本的镜像拉取命令，创建 GitHub Release。重跑工作流时会保留已存在的 Release。工作流使用内置的 `GITHUB_TOKEN`，无需另行配置个人令牌。

## 维护内置菜谱和图册

- 图册使用站点 images-1k 资源，红烧鱼头取自同一仓库的 JPEG。使用 `node scripts/catalog.mjs <图片版仓库路径> <按分类组织的JPEG目录>` 生成本地 WebP 封面、长图和 `lib/catalog.json`。图片版仓库完成 Git LFS 拉取后也可用其 public/images/dishes 作为图片目录。
- 菜品库首次安装由 `lib/db/catalog.ts` 执行，厨房技巧只进入图册。安装标识防止重启时覆盖家庭编辑或恢复已删除菜品。调整内置菜谱后，已有数据库需单独迁移。
