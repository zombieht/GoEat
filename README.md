<p align="center">
  <img src="public/icon-192.png" width="76" alt="饭搭子的猫咪饭碗标志">
</p>

<h1 align="center">饭搭子 GoEat</h1>

<p align="center"><strong>家人一起点菜，轮流掌勺。</strong></p>

<p align="center">
  <a href="#快速部署">快速部署</a> ·
  <a href="#第一顿饭">第一顿饭</a> ·
  <a href="#备份与更新">备份与更新</a> ·
  <a href="doc/API.md">API</a>
</p>

![GoEat 首页，左侧是近期饭局和掌勺人，右侧是可以直接加入饭局的今日灵感](doc/screenshots/home.jpg)

**今晚吃什么？** 在家里的 NAS 或电脑上部署 GoEat，家人打开手机浏览器就能点菜。有人想吃清蒸鲈鱼，有人点了可乐鸡翅，掌勺的人只需看一张实时更新的菜单。

内置 **324 道菜谱**和 **17 张厨房技巧图**，支持中英文切换。菜谱图片随应用提供，家庭数据和上传的照片保存在自己的设备上。

**[v1.0.5 更新说明](CHANGELOG.md#v105)** · [智能图文菜谱](#智能图文菜谱) · [收藏与智能购物清单](#收藏与智能购物清单) · [添加到手机主屏幕](#添加到手机主屏幕)

## 手机上点菜

<p align="center">
  <a href="doc/screenshots/login.jpg"><img width="32%" src="doc/screenshots/login.jpg" alt="登录页，选择家庭成员头像"></a>
  <a href="doc/screenshots/order.jpg"><img width="32%" src="doc/screenshots/order.jpg" alt="饭局页，选择菜品并从底部查看全家菜单"></a>
  <a href="doc/screenshots/book.jpg"><img width="32%" src="doc/screenshots/book.jpg" alt="图解菜谱，按菜名或分类查找做法"></a>
</p>

- **选头像登录** · 每位家人都有自己的账号，同一台设备也能切换成员。
- **点菜和取消** · 同一场饭局中，多人点同一道菜只做一份。网格和列表视图都可以点「＋」点菜，点「✓」取消自己点的这道菜。手机上点底部的已点菜品汇总条，就能查看每道菜的点菜人名单，关闭后可在原位置继续选菜。拿不定主意时，试试「随便来点」。
- **找菜和继续浏览** · 菜品库和点菜页首批显示 12 道，下滑接近列表底部时自动加载下一页，每次最多追加 30 道。加载失败时可点击重试。搜索和分类覆盖整个菜品库。切回已访问的底部标签时，优先显示短期缓存并在后台核对数据。页面会尝试恢复上次的滚动位置，菜品库还会记住搜索词、分类和已加载的菜品。刷新页面或退出账号后清空这些浏览记录。
- **边选边看做法** · 点图片或菜名，从底部打开菜谱详情，也可以在详情里点菜或取消。也可以直接打开 `/cookbook` 浏览公开图册，无需登录，家庭私房菜不会出现在这里。

## 快速部署

使用 Docker Compose v2，支持 Linux AMD64 和 ARM64。镜像发布后，默认从 [GitHub Packages](https://github.com/zombieht/GoEat/pkgs/container/goeat) 拉取公开镜像，无需登录。查看 [最新版本](https://github.com/zombieht/GoEat/releases/latest) · [更新日志](CHANGELOG.md)。

> [!IMPORTANT]
> **默认手动更新**，Compose 不挂载 Docker 套接字。需要[网页一键更新](#网页一键更新)时，再按下方说明启用。

**在 NAS 管理界面部署** · 新建 Compose 项目，粘贴 [docker-compose.yml](docker-compose.yml) 的完整内容，确认项目目录可持久保存 `./data`，检查挂载后启动。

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

### 常用配置

在 `docker-compose.yml` 同一目录的 `.env` 文件中按需设置。修改后执行 `docker compose up -d`。

| 需求 | 设置 |
| --- | --- |
| 将访问端口改为 5173 | `GOEAT_PORT=5173` |
| 使用最新正式版（默认） | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:latest` |
| 固定到指定版本 | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:v1.0.5` |

固定版本时，请把示例标签换成 [Releases](https://github.com/zombieht/GoEat/releases) 中已发布的版本。也可以使用 `sha-<完整提交哈希>` 标签。已有部署请沿用原数据目录、端口和容器名 `goeat`，避免重复创建服务。

## 第一顿饭

默认每天自动安排午餐和晚餐。想临时加一顿，点首页的「新建饭局」即可。

> **公网部署前**，请先在内网创建管理员。新家庭默认开放注册且没有注册口令，陌生人注册后也能使用已启用的 AI 功能，消耗你的额度。请关闭注册或设置随机注册口令。公网访问请使用 HTTPS，并通过防火墙限制对应用端口的直接访问。

1. **创建家庭**　设置家庭名称、管理员昵称和 6 位数字密码。点右上角头像进入「我的 → 家庭管理」，检查时区、注册开关和注册口令。
2. **邀请家人**　家人在登录页点「注册」，填写昵称、设置密码，并按提示输入注册口令。下次点自己的头像登录即可。家人加入后可关闭注册。
3. **选好今晚的菜**　从「近期饭局」进入晚餐，或在「今日灵感」点加号选择饭局。管理员可以调整饭局的重复日期、开饭时间和点菜截止时间。

### 查看全家菜单

手机上点底部的绿色汇总条，电脑上直接看右侧的「大家点了什么」。例如两个人都点了可乐鸡翅，菜单只显示一道可乐鸡翅，下面列出两人的名字。点菜截止前，普通成员可以点「大家点了什么」里的垃圾桶取消自己的选择，最后一人取消后菜品才会消失。管理员和本场掌勺人还可以确认「删除整道菜」，一次取消所有人对这道菜的选择。选菜区的对勾始终只取消本人点菜。整道删除后，其他成员的点菜状态和购物清单会自动更新。若「已点」中已没有菜，页面会切回「全部」。确认菜单和可用食材后，点「截止并开做」。

![电脑端晚餐菜单，左侧选择分类，中间选菜，右侧汇总四个人点的四道菜](doc/screenshots/desktop.jpg)

| 想做什么 | 去哪里 |
| --- | --- |
| 加入家里的拿手菜，导入或导出菜单 | 菜品库 |
| 记录家里现有的食材 | 冰箱 |
| 饭后评分、回看以前吃过什么 | 饭局 |
| 看看家人各自下厨的次数 | 贡献墙 |
| 接入快捷指令或 Home Assistant | 我的 → 开放 API，参阅 [API 文档](doc/API.md) |

图中家庭成员和订单均为演示数据。上游图解由 AI 生成，可能与文字做法有差异，请结合实际情况判断。

## 智能图文菜谱

打开「菜品库 → 添加」，选择一种录入方式。菜谱链接导入已移除，原有菜品和菜单文件导入导出不受影响。

- **手动添加**　直接填写菜品信息，可以用普通文字或图文菜谱。
- **截图识别**　上传或粘贴 1–6 张同一道菜的 JPG、PNG 或 WebP 图片。可选一张裁剪为封面。默认允许 AI 补全，预览时会列出模型标注的推测。关闭补全时只要求模型提取原文，食材或步骤不全时使用文字草稿。
- **菜名生成**　输入菜名即可生成，默认 2 人份，可调整人数和口味。两种 AI 方式都先生成可编辑草稿，请核对食材、用量和做法，点击「添加」后才保存。

在「我的 → 家庭管理 → AI 设置」中，分别展开「文本模型」和「生图模型」。两项可以使用不同供应商，各自启用、测试和保存。每张卡片只保留自己的密钥，切换接口地址后请重新输入对应密钥。升级时，已配置生图的家庭会将原有连接信息保留为独立的生图配置。

- **文本模型**　可选 DeepSeek、Google Gemini、OpenAI 或自定义兼容服务。菜名生成、智能配餐和截图识别共用一个文本模型。截图识别需要模型支持图片输入。原来单独指定了不同视觉模型的家庭，升级后截图识别会暂停，请确认新模型支持图片再开启。「测试连接」会发送简短请求，开启截图识别后还会发送一张纯色测试图，可能产生模型费用。
- **生图模型**　可选 Google Gemini、OpenAI 或兼容 `/images/generations` 并返回 Base64 图片的自定义服务。开启「自动生成封面」后，保存无封面的菜品就会排队生成图片。关闭文本模型不影响生图。「检查模型」只查询供应商的模型列表，无法验证实际生图额度。未提供模型列表的网关可以手动填写模型名。
- **示例**　文本模型选 DeepSeek，生图模型选 Google Gemini 并填写 `gemini-nano-banana-3`，分别输入各自的 API Key 并保存。也可以两项都选 Gemini，文本模型使用 `gemini-flash-lite-latest`。

已有封面、上传照片和截图裁剪封面优先。打开编辑器、生成草稿和批量导入均不会触发生图，也不会批量处理旧菜品。生图服务会收到菜名、简介和部分食材与步骤。Google 官方接口还会收到按菜名及标签匹配的内置封面参考图，不会发送其他家庭照片。每次生图可能产生费用。图片转为 WebP 保存在本地，生图失败不影响菜品保存。

菜品库的网格和列表会显示封面生成进度。进度条按本轮生图的等待时间模拟，先快后慢，约一分钟后停在 95%，不代表模型的实际完成比例。刷新页面可恢复进度，自动重试时重新开始。图片提前生成也会立即补满进度条并淡入封面。

**生图任务恢复与重试**

- 菜品和生图任务在同一事务中写入 SQLite 的 `dish_cover_jobs` 表。每道菜最多一个任务，成功后自动移除。请持久化整个数据目录，包含数据库和上传图片。
- 服务器启动时自动检查队列，之后每 2 秒检查一次。正在生图的任务每 10 秒续约，异常停机后会在最后一次续约约 30 秒后恢复。已排队的任务保留原定执行时间。关闭自动生成封面时暂停领取，恢复配置后继续。
- 超时、限流和服务端临时故障会依次等待 30 秒、2 分钟、10 分钟再试，初次请求加上重试最多 4 次。请求参数、认证或权限错误直接标记为 `failed`。修正配置后，重新保存无封面的菜品即可再次排队。排查可查看 `dish_cover_jobs` 的 `status`、`attempts`、`available_at`（Unix 秒）及 `last_error`。
- 重启时如果模型已经接受请求但本地还未保存结果，重新发起请求可能再次计费。生成期间上传的照片优先，过期任务不能覆盖新封面。

生成时，菜名、人数和要求或所选图片会发给配置的模型服务。请先遮挡截图中的私人信息。GoEat 不保存识别原图，只有用户选择的封面会随菜品保存。

不配置模型也可以在添加菜品时选择「图文菜谱」，手动填写原方人数、食材和步骤。封面和难度可留空。GoEat 使用本地图标排版。已有内置菜品继续展示原图解。

<p align="center">
  <a href="doc/screenshots/recipe-card.jpg"><img width="300" src="doc/screenshots/recipe-card.jpg" alt="南派红烧肉图文菜谱导出示例，含封面、食材和分步做法"></a>
</p>

- **分享长图** · 点「保存长图」下载原方用量的 PNG。菜单导出和导入也会保留可编辑的图文信息。
- **购物清单** · 每道菜只算一份原方，与点菜人数无关。开启智能购物清单后，系统按菜品汇总图文菜谱的食材，扣除可换算的库存。范围、少许等不确定用量需人工核对。

## 收藏与智能购物清单

<p align="center">
  <a href="doc/screenshots/library.jpg"><img width="32%" src="doc/screenshots/library.jpg" alt="菜品库的收藏和常吃分类"></a>
  <a href="doc/screenshots/meal.jpg"><img width="32%" src="doc/screenshots/meal.jpg" alt="从饭局顶部打开智能购物清单"></a>
  <a href="doc/screenshots/shopping.jpg"><img width="32%" src="doc/screenshots/shopping.jpg" alt="全家共享待购食材、用量和已买进度"></a>
</p>

**收藏** · 在菜品库或点菜页点爱心，两个页面都能用「收藏」筛选。点击后爱心立即变色，保存失败会恢复并提示。收藏跟随个人账号。「常吃」按本人点过这道菜的已完成饭局数排序，次数相同优先展示最近的，最多显示 12 道。同一顿点多份只算一次。

**开启购物清单** · 管理员进入「我的 → 家庭管理 → 家庭设置」，打开「智能购物清单」并保存。默认关闭。开启后，全家都能从饭局顶部进入该顿饭的清单。关闭后隐藏入口、停止访问，保留已有记录。

1. 点菜后，清单在本地解析菜谱，合并相同食材，按每道菜一份估算用量。无需配置 AI 服务。录入私房菜时，在做法中单独写一行「食材」，下面每行写一项，例如「土豆 200 克」「鸡蛋十二个」或「生姜半块」，再用「步骤」另起一段。
2. **查看待购量**　普通食材保留原单位，例如 500 克五花肉、200 毫升牛奶。多道菜混用克、千克或斤时，合并为克计算，升和毫升合并为毫升。扣除未过期的库存后显示还需购买的量，库存充足的食材单独折叠。
3. **查看葱姜蒜购买参考**　大蒜每 10 瓣约 1 头，生姜每 8 片约 1 小块，小葱、香葱每 6 根约 1 小把。购买参考向上取整，同时显示菜谱用量。大蒜按头记录库存、菜谱只按瓣计算时，每头按 10 瓣估算，请核对实际大小。
4. **检查常备品**　盐、糖、生抽等默认折叠，不计入采购进度。展开后点「＋ 加入待购」只补买本餐所需。记录显示已用完、已过期或可换算的库存不足时，自动列入待购。火锅底料、豆瓣酱等默认正常列出。点食材旁的「⋯」可设置或取消家庭常备品，对全家所有饭局生效，也可只忽略本次采购。
5. 买到后点选食材，全家同步进度。点菜或库存变动后请重新核对清单，单位不匹配或用量不明确时可手动补充。勾选不会把采购项写入冰箱，也不会扣减实际库存。

### 添加到手机主屏幕

在生产环境通过 **HTTPS** 打开 GoEat，进入「我的 → 添加到主屏幕」。支持安装提示的浏览器可直接安装。iPhone 或 iPad 请用 Safari 的「分享 → 添加到主屏幕」。开发测试可用 `localhost`，普通局域网 IP 的 HTTP 地址仍可在线点菜，但无法启用离线缓存。

联网打开 `/cookbook` 并点开图解大图后，断网重新打开应用可查看已缓存的公开图解，最多保留 12 张大图和 96 张菜品缩略图。浏览器可能回收缓存。离线功能不会缓存家庭页面、上传文件或 API 数据，点菜和共享购物仍需连接服务器。

## AI 密钥存储

文本和生图 API Key 使用 AES-256-GCM 分别加密，绑定模型用途和接口地址。升级前请先加密备份旧数据。新版首次启动时自动迁移旧配置，成功后无需重新输入。旧备份中仍可能包含明文，若已外泄，请在供应商处撤销并更换 Key。

- **默认部署**　第一次保存或迁移非空 Key 时，服务自动生成 `DATA_DIR/llm.secret`（Docker 中为 `/data/llm.secret`）。仅获得数据库文件无法解密 Key，拿到整个数据目录的人仍可解密。
- **分开保管**　首次加密前，可用 `openssl rand -hex 32` 生成 64 位十六进制主密钥，通过 `LLM_ENCRYPTION_KEY` 提供。Compose 读取项目目录的 `.env`，本地 Next.js 可用 `.env.local`。手动运行 `npm run db:migrate` 时请确保进程环境中的主密钥和数据目录与服务一致。
- **恢复与回滚**　环境变量优先于文件。已有密文必须沿用原主密钥，不能直接换成随机新值。若启动日志提示密钥异常，请恢复匹配的主密钥后重启。迁移失败会保留原数据，未迁移的 Key 仍是明文。旧版无法读取新密文，回滚请恢复升级前备份。

## 备份与更新

### 先备份数据

在 Compose 项目目录执行以下命令。备份包含家庭数据和会话密钥，默认还包含解密 AI 凭据所需的 `llm.secret`。使用外部主密钥时，请另行安全备份该密钥，恢复时同时提供。请限制 `./data` 的读取权限，加密保存备份，避免通过公网提供数据目录或备份文件的下载。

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

若启动或健康检查失败，更新助手会尝试恢复原容器。**恢复容器不会回滚数据库迁移**，必要时请从备份恢复数据。更新期间可运行 `docker logs -f goeat-update` 查看进度。如果宿主机重启打断更新，请用 `docker ps -a` 检查 `goeat` 和 `goeat-previous-*`，避免两个实例同时写入数据库。

### 手动更新

备份后，在原 Compose 项目目录执行以下命令。使用固定版本时，先修改 `.env` 中的镜像标签。

```sh
docker compose pull goeat
docker compose up -d goeat
docker compose logs --tail=50 goeat
```

## 开发与发布

<details>
<summary><strong>本机运行、测试与反向代理</strong></summary>


推荐使用 Node.js 26 LTS，与 CI 和 Docker 一致。也支持 Node.js 24 LTS。使用 nvm 时，在项目根目录运行 `nvm install` 和 `nvm use` 读取 `.nvmrc`。切换版本后重新安装依赖。

```sh
npm ci
npm run build
npm start
```

打开 [家庭厨房](http://localhost:5173/) 或 [图解菜谱](http://localhost:5173/cookbook)。如需让同一可信内网的手机访问，请停止本机服务，改用 `npx next start -H 0.0.0.0 -p 5173`。

- **开发与测试**　运行 `npm run dev` 开发，运行 `npm test` 执行自动化测试。提交前运行 `npm run lint -- --max-warnings=0` 和 `npx tsc --noEmit`，分别检查代码规则和类型。生产构建会预生成 `public/thumbnails/` 中的预览图，无需备份这个目录。
- **浏览器回归测试**　安装 Google Chrome，运行 `npm run build` 后执行 `npm run test:browser`。测试使用临时数据目录和随机本机端口，结束后自动清理。覆盖三种菜品录入方式、菜单上传、键盘焦点、头像保存、贡献墙实时刷新和购物清单常备品跨饭局同步。模型服务和菜单上传响应由测试模拟，无需外部模型密钥。缓存失效测试随 `npm test` 运行。生产构建后可用 `npm run test:cover-restart` 验证强制停服、自动恢复及故障重试，使用临时数据库和本地模拟模型，约需一分钟。
- **开发中新增数据库字段**　热更新不会重新执行启动迁移。若开发服务器运行期间新增了 `drizzle/` 迁移，先备份数据，再重启开发服务器，或在相同的 `DATA_DIR` 下执行 `npm run db:migrate`。
- **本地构建镜像**　在源码目录的 `docker-compose.yml` 中注释 `image:`，取消 `build: .` 的注释，然后运行 `docker compose up -d --build`。
- **反向代理**　实时同步使用 `/api/sync`。建议关闭该路径的响应缓冲并允许长连接。推送不可用时，浏览器会约每 3 秒轮询一次。标签页进入后台时暂停，返回前台时恢复。
- **镜像检查**　在仓库根目录使用本机 Docker、Bash 和 Node.js 执行下面的命令。测试使用临时容器，以 `app` 用户验证目录权限、SQLite 读写、Sharp 图片转码、图册和缩略图，不挂载家庭数据目录。

```sh
docker build --pull -t goeat:ci .
bash scripts/test-image.sh goeat:ci
```

发布工作流在 Linux AMD64 和 ARM64 上分别构建并验证完整镜像（日常 CI 仅验证 `deps` 依赖阶段）。构建时从 standalone 副本移除重复的静态资源和迁移目录，最终镜像按变更频率分层复制，将 `public` 前置以提升后续升级时的层缓存命中率；原生模块按 Debian glibc 和当前架构保留。调整基础镜像或升级 Sharp、better-sqlite3 时，请一并检查[裁剪脚本](scripts/prepare-standalone.mjs)和两个架构的运行结果。

- **同步和缓存**　有在线订阅时，服务端监听 SQLite 数据库和 WAL 文件，合并短时间内的写入后读取已提交的版本。每 4 秒额外核对一次，兼容不支持文件通知的挂载目录。首页、饭局、菜品库、冰箱和贡献墙复用服务端查询结果，最长 30 秒，相关数据版本变化后立即失效。涉及个人点菜的查询按成员隔离。

</details>

<details>
<summary><strong>发布正式版本到 GitHub Release 和 GHCR</strong></summary>

[发布工作流](.github/workflows/packages.yml) 仅在新建并推送 `v主版本.次版本.修订号` 格式的标签时发布。普通分支推送、合并 PR、修改或删除已有标签，以及 `v1.0`、`v1.0.0-beta.1` 等标签均不会发布。

1. 将 `package.json` 和 `package-lock.json` 的项目版本同步为 `1.0.5`。在 [CHANGELOG.md](CHANGELOG.md) 顶部新增与标签完全一致的二级标题，例如 `## v1.0.5`。用中文写本版变化和升级注意事项。正文可用三级标题、列表和代码块，到下一个二级标题或文件末尾结束。
2. 运行 `node scripts/release-notes.mjs v1.0.5` 预览将写入 Release 的正文。标签与项目版本不一致、标题缺失、重复或正文为空时，工作流会在构建镜像前停止。
3. 在干净目录中运行 `npm ci`、`npm test`、`npm run lint -- --max-warnings=0` 和 `npm run build`。再按上面的镜像检查步骤验证最终运行环境。若 `npm ci` 提示锁文件缺少条目，请用镜像对应版本的 npm 在干净目录中运行 `npm install --package-lock-only --ignore-scripts`，检查并提交锁文件差异，再次验证。
4. 确认目标提交包含更新日志、提取脚本和工作流，推送到 `main` 并等待 CI 通过，再为该提交创建并推送未使用的版本标签。下列命令会触发正式发布，请替换示例版本号。

```sh
git tag -a v1.0.5 -m "GoEat v1.0.5"
git push origin refs/tags/v1.0.5
```

[Actions](https://github.com/zombieht/GoEat/actions) 在 AMD64 和 ARM64 上分别构建并测试镜像，验证 Compose 启动、图册和数据库。AMD64 还会检查可选的 Docker 套接字和端口配置。从 v1.0.1 开始，工作流会使用已发布的 `latest` 镜像测试容器替换和数据保留。两种架构都通过后，GHCR 发布版本标签、`latest` 和提交哈希标签。容器内版本号取自 Git 标签。

镜像发布成功后，Actions 从**该标签指向的提交**读取中文更新说明，附上该版本的镜像拉取命令，创建 GitHub Release。重跑工作流时会保留已存在的 Release。工作流使用内置的 `GITHUB_TOKEN`，无需另行配置个人令牌。

</details>

## 数据来源与授权

- 家庭点菜功能基于 [GanCook](https://github.com/Gloridust/GanCook) 提交 `03bd9b5cc1562f120c26abb53f62bec3ae64460a`。保留 [MIT 授权](LICENSE)。更多功能见[上游说明](doc/GanCook.md)和 [API 文档](doc/API.md)，部署以本页为准。
- 图文来自 [king-jingxiang/HowToCook](https://github.com/king-jingxiang/HowToCook/tree/5eacdadecac3708c3ec59aa2bcd32aaaa804e22e)，保留 [MIT 授权](public/HowToCook-LICENSE.txt)。原始文字菜谱来自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)，见[原始许可](public/HowToCook-original-LICENSE.txt)。

<details>
<summary><strong>维护内置菜谱和图册</strong></summary>

- 图册使用站点 images-1k 资源，红烧鱼头取自同一仓库的 JPEG。使用 `node scripts/catalog.mjs <图片版仓库路径> <按分类组织的JPEG目录>` 生成本地 WebP 封面、长图和 `lib/catalog.json`。图片版仓库完成 Git LFS 拉取后也可用其 public/images/dishes 作为图片目录。
- 菜品库首次安装由 `lib/db/catalog.ts` 执行，厨房技巧只进入图册。安装标识防止重启时覆盖家庭编辑或恢复已删除菜品。调整内置菜谱后，已有数据库需单独迁移。

</details>
