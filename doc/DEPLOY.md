# 部署、加密与运维

[← 返回项目首页](../README.md)

## Docker Compose 与 NAS 部署

使用 Docker Compose v2，支持 Linux AMD64 和 ARM64。镜像发布后，默认从 [GitHub Packages](https://github.com/zombieht/GoEat/pkgs/container/goeat) 拉取公开镜像，无需登录。查看 [最新版本](https://github.com/zombieht/GoEat/releases/latest) · [更新日志](../CHANGELOG.md)。

> [!IMPORTANT]
> **默认手动更新**，Compose 不挂载 Docker 套接字。需要[网页一键更新](#网页一键更新)时，再按下方说明启用。

**在 NAS 管理界面部署** · 新建 Compose 项目，粘贴 [docker-compose.yml](../docker-compose.yml) 的完整内容，确认项目目录可持久保存 `./data`，检查挂载后启动。

**在终端部署** · 下载配置到独立目录。

```sh
mkdir -p goeat && cd goeat
curl -fsSL https://raw.githubusercontent.com/zombieht/GoEat/main/docker-compose.yml -o docker-compose.yml
```

确认配置后启动服务。

```sh
docker compose pull
docker compose up -d
docker compose ps
```

**打开家庭厨房** · 在同一局域网访问 `http://服务器局域网IP:3000`，例如 `http://192.168.1.10:3000`。在部署机器上可以直接打开 [localhost:3000](http://localhost:3000)。第一位完成初始化的成员是管理员，请先创建家庭，再分享地址。

> **公网部署前**，请先在内网创建管理员。新家庭默认开放注册且没有注册口令，陌生人注册后也能使用已启用的 AI 功能，消耗你的额度。请关闭注册或设置随机注册口令。公网访问请使用 HTTPS，并通过防火墙限制对应用端口的直接访问。

### 常用配置

在 `docker-compose.yml` 同一目录的 `.env` 文件中按需设置。修改后执行 `docker compose up -d`。

| 需求 | 设置 |
| --- | --- |
| 将访问端口改为 5173 | `GOEAT_PORT=5173` |
| 使用最新正式版（默认） | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:latest` |
| 固定到指定版本 | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:v1.x.y` |

固定版本时，请把示例标签换成 [Releases](https://github.com/zombieht/GoEat/releases) 中已发布的版本。也可以使用 `sha-<完整提交哈希>` 标签。已有部署请沿用原数据目录、端口和容器名 `goeat`，避免重复创建服务。

外部定时任务建议使用 `POST /api/cron/tick`，通过请求头 `Authorization: Bearer <CRON_SECRET>` 传递密钥，避免写入 URL 日志。在支持该开关的镜像中，将应用容器环境变量设为 `CRON_ALLOW_QUERY_SECRET=0` 可关闭 URL 查询参数 `?secret=` 鉴权。旧版镜像会忽略该变量，升级前请先将定时任务切换到请求头。

### 跨版本升级

先阅读[更新日志与升级说明](../CHANGELOG.md)，检查所跨版本的迁移要求。

**从 v1.0.7 升级到 v1.1.x**　请先停服备份整个 `./data` 目录，保留原有密钥和挂载路径。新版首次启动会自动迁移数据库和推送配置。如需回滚，请恢复升级前的备份，详见[备份与更新](#备份与更新)。

## AI 与推送密钥存储

文本模型 API Key、生图模型 API Key 与消息推送渠道的 Webhook 地址均使用 AES-256-GCM 分别加密存储，并绑定用途/接口地址或渠道 ID。推送渠道默认仅允许公网 HTTPS 地址（防 SSRF），接入局域网 Bark / Home Assistant 时可在渠道设置中显式开启「允许 HTTP 或内网地址」（旧版升级时，已有的内网或 HTTP 推送渠道会自动开启该开关，确保推送不中断）。升级前请先加密备份旧数据。新版首次启动时自动迁移旧配置，成功后无需重新输入。旧备份中仍可能包含明文，若已外泄，请在供应商处撤销并更换 Key / Webhook。

- **默认部署**　第一次保存或迁移非空 Key 时，服务自动生成 `DATA_DIR/llm.secret`（Docker 中为 `/data/llm.secret`）。仅获得数据库文件无法解密 Key，拿到整个数据目录的人仍可解密。
- **分开保管**　首次加密前，可用 `openssl rand -hex 32` 生成 64 位十六进制主密钥，通过 `LLM_ENCRYPTION_KEY` 提供。Compose 读取项目目录的 `.env`，本地 Next.js 可用 `.env.local`。手动运行 `npm run db:migrate` 时请确保进程环境中的主密钥和数据目录与服务一致。
- **恢复与回滚**　环境变量优先于文件。已有密文必须沿用原主密钥，不能直接换成随机新值。若启动日志提示密钥异常，请恢复匹配的主密钥后重启。迁移失败会保留原数据，未迁移的 Key 仍是明文。旧版无法读取新密文，回滚请恢复升级前备份。

## 备份与更新

### 先备份数据

**方式一：网页端在线安全备份（免停服）**

管理员进入「我的 → 家庭管理 → 数据安全备份」点「下载完整备份 (.zip)」。服务端会使用 SQLite 在线备份接口生成一致性 `app.db` 快照并打包 `uploads/` 中的图片（自动跳过临时导入文件与 `*.secret` 密钥文件）。恢复时请另行保留原 `data/*.secret` 文件或对应环境变量。

**方式二：停服整目录打包（含密钥）**

在 Compose 项目目录执行以下命令。备份包含家庭数据和会话密钥，默认还包含解密凭据所需的 `llm.secret`。使用外部主密钥时，请另行安全备份该密钥，恢复时同时提供。请限制 `./data` 的读取权限，加密保存备份，避免通过公网提供数据目录或备份文件的下载。

```sh
docker compose stop goeat
tar -czf "goeat-data-$(date +%Y%m%d-%H%M%S).tar.gz" ./data
docker compose start goeat
```

请完整保留 `./data`。数据库位于 `data/app.db`，上传文件位于 `data/uploads`。另行保存 Compose 配置和自定义的 `.env`。

### 网页一键更新

适用于标准 Linux Docker Engine、官方 `latest` 镜像和默认容器主机名。固定版本或本地构建请使用[手动更新](#手动更新)。

仅在可信主机上启用。套接字允许容器控制宿主机 Docker。要启用，请在 `docker-compose.yml` 的 `volumes` 下取消 `- /var/run/docker.sock:/var/run/docker.sock` 这一行的注释，执行 `docker compose up -d goeat`。

1. 管理员在「我的 → 家庭管理 → 关于与更新」点「检查更新」，应用会比较当前镜像与 GHCR 上 `latest` 的摘要。
2. 有新版时先完成备份，再点「立即更新」。拉取并核对镜像后，服务会短暂停机。更新期间请勿同时运行 Compose 操作。
3. 临时容器 `goeat-update` 会保留数据挂载、端口、网络和环境配置。新容器通过健康检查后，旧容器会被删除，页面自动刷新。

若启动或健康检查失败，更新助手会尝试恢复原容器。更新助手会在停服前自动留存一份 `data/app.db.pre-update` 数据库快照；**恢复容器不会回滚数据库迁移**，必要时可从该快照或升级前备份恢复数据。更新期间可运行 `docker logs -f goeat-update` 查看进度。如果宿主机重启打断更新，请用 `docker ps -a` 检查 `goeat` 和 `goeat-previous-*`，避免两个实例同时写入数据库。

### 手动更新

备份后，在原 Compose 项目目录执行以下命令。使用固定版本时，先修改 `.env` 中的镜像标签。

```sh
docker compose pull goeat
docker compose up -d goeat
docker compose logs --tail=50 goeat
```

## 反向代理与实时同步

- **反向代理**　实时同步使用 `/api/sync`。建议关闭该路径的响应缓冲并允许长连接。推送不可用时，浏览器会约每 3 秒轮询一次。标签页进入后台时暂停，返回前台时恢复。

- **同步和缓存**　有在线订阅时，服务端监听 SQLite 数据库和 WAL 文件，合并短时间内的写入后读取已提交的版本。每 4 秒额外核对一次，兼容不支持文件通知的挂载目录。首页、饭局、菜品库、冰箱和贡献墙复用服务端查询结果，最长 30 秒，相关数据版本变化后立即失效。涉及个人点菜的查询按成员隔离。

## 健康检查与成员密码重置

容器内建 `/api/health` 轻量探活端点（无需登录，仅校验 SQLite 可读并返回版本号），可直接接入 Uptime Kuma 等 NAS 监控面板。

家庭成员忘记 6 位 PIN 时，管理员可在「家庭管理 → 家庭成员」中为其重置密码，无需删号即可恢复访问，且旧设备会话会立即失效。
