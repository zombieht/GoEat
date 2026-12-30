<p align="center">
  <img src="public/icon-192.png" width="76" alt="饭搭子的猫咪饭碗标志">
</p>

<h1 align="center">饭搭子 GoEat</h1>

<p align="center"><strong>家人一起点菜，轮流掌勺 —— 开源自托管家庭厨房协作应用</strong></p>

<p align="center">
  <a href="https://github.com/zombieht/GoEat/releases"><img src="https://img.shields.io/github/v/release/zombieht/GoEat?label=Release" alt="最新正式版"></a>
  <a href="https://github.com/zombieht/GoEat/pkgs/container/goeat"><img src="https://img.shields.io/badge/Docker-AMD64%20%7C%20ARM64-2496ED?logo=docker&logoColor=white" alt="Docker AMD64 / ARM64"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/zombieht/GoEat" alt="MIT License"></a>
  <a href="doc/GUIDE.md"><img src="https://img.shields.io/badge/i18n-%E4%B8%AD%E6%96%87%20%7C%20English-16a34a" alt="中文 / English"></a>
</p>

<p align="center">
  <a href="#核心功能">核心功能</a> ·
  <a href="#界面预览">界面预览</a> ·
  <a href="#快速部署">快速部署</a> ·
  <a href="#备份与更新">备份与更新</a> ·
  <a href="#文档索引">文档索引</a>
</p>

![GoEat 首页，左侧是近期饭局和掌勺人，右侧是可以直接加入饭局的今日灵感](doc/screenshots/home.jpg)

把 GoEat 部署在自家 NAS 或电脑上，家人用手机浏览器点菜，掌勺的人看一张实时更新的菜单就够了。

内置 **324 道图解菜谱** 和 **17 张厨房技巧图**，支持中英文切换。家庭数据和照片保存在本地设备上，无需配置 AI 就能完成从点菜到饭后评分的全过程。

## 核心功能

- **全家实时点菜**　同一餐点的同一道菜自动合并，每人可选口味标签或写备注，开饭前还能重新开放点菜。
- **图解菜谱与公开图册**　用菜名、别称或食材找菜，按收藏或常吃筛选，也可免登录打开 `/cookbook` 查做法。
- **买菜与冰箱**　清单自动汇总待购量并提供葱姜蒜购买参考，按棵、块、盒分批入库可避免重复记账，支持快录、批量清理和饭后一键扣减。
- **可选 AI 功能**　输入菜名生成图文菜谱、截图识菜、自动生成封面或拍小票批量入库，文本与生图模型可分别选择供应商。
- **家庭美食志与贡献墙**　饭后为这顿饭评分，点热力图回看当天菜单，从家庭招牌菜和「好久没吃了」里挑下一餐。
- **自托管与集成**　单容器运行，SQLite 本地持久化，支持多渠道通知、PWA 离线查看已缓存的公开图解和开放 API。

## 界面预览

**手机端** · 选头像登录、加入饭局、查看图解

<p align="center">
  <a href="doc/screenshots/login.jpg"><img width="32%" src="doc/screenshots/login.jpg" alt="登录页，选择家庭成员头像"></a>
  <a href="doc/screenshots/order.jpg"><img width="32%" src="doc/screenshots/order.jpg" alt="饭局页，选择菜品并从底部查看全家菜单"></a>
  <a href="doc/screenshots/book.jpg"><img width="32%" src="doc/screenshots/book.jpg" alt="图解菜谱，按菜名或分类查找做法"></a>
</p>

**电脑与手机** · 掌勺人查看全家菜单，买菜的人同步勾选食材

<p align="center">
  <a href="doc/screenshots/desktop.jpg"><img width="75%" src="doc/screenshots/desktop.jpg" alt="电脑端选菜与全家菜单"></a>
  <a href="doc/screenshots/shopping.jpg"><img width="22%" src="doc/screenshots/shopping.jpg" alt="手机端共享购物清单"></a>
</p>

截图使用演示数据。点击图片可查看大图。

## 快速部署

使用 Docker Compose，支持 Linux AMD64 / ARM64。[GHCR 公开镜像](https://github.com/zombieht/GoEat/pkgs/container/goeat) 可免登录拉取。

### 终端启动

```sh
mkdir -p goeat && cd goeat
curl -fsSL https://raw.githubusercontent.com/zombieht/GoEat/main/docker-compose.yml -o docker-compose.yml
docker compose pull && docker compose up -d
```

使用 NAS 管理界面时，新建 Compose 项目，粘贴 [docker-compose.yml](docker-compose.yml) 的全部内容，确认 `./data` 可持久保存后启动。

### 常用配置

按需在项目目录的 `.env` 中设置，修改后执行 `docker compose up -d`。

| 需求 | 设置 |
| --- | --- |
| 将访问端口改为 5173 | `GOEAT_PORT=5173` |
| 使用最新正式版（默认） | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:latest` |
| 固定到指定版本 | `GOEAT_IMAGE=ghcr.io/zombieht/goeat:v1.x.y` |

固定版本时，将 `v1.x.y` 换成 [Releases](https://github.com/zombieht/GoEat/releases) 中的实际标签。

### 第一次开饭

1. **创建家庭**　在本机打开 [localhost:3000](http://localhost:3000) 或在内网访问 `http://服务器IP:3000`，设置家庭名称、管理员昵称和 6 位数字密码。
2. **邀请家人**　在「我的 → 家庭管理」设置注册口令，将地址和口令分享给家人，邀请他们在登录页注册。
3. **点菜开做**　进入「近期饭局」里的晚餐，点「＋」选菜，认领掌勺后查看全家菜单，确认后点「截止并开做」。

> [!CAUTION]
> 公网部署前，请先在内网创建管理员，关闭注册或设置随机注册口令。启用 HTTPS，并用防火墙限制对应用端口的直接访问。

## 备份与更新

管理员在「我的 → 家庭管理 → 数据安全备份」下载在线备份 `.zip`。压缩包不含密钥，请另行保存密钥文件或对应环境变量。

默认手动更新。备份后在原 Compose 项目目录执行以下命令，固定版本的用户请先修改镜像标签。

```sh
docker compose pull goeat && docker compose up -d goeat
```

详见[停服打包](doc/DEPLOY.md#先备份数据)、[网页一键更新](doc/DEPLOY.md#网页一键更新)和[加密密钥管理](doc/DEPLOY.md#ai-与推送密钥存储)。

## 文档索引

| 文档 | 内容 |
| --- | --- |
| [使用指南与 AI 配置](doc/GUIDE.md) | 点菜、图文菜谱、购物清单、冰箱与离线图册 |
| [部署、加密与运维](doc/DEPLOY.md) | NAS 部署、密钥、备份、更新与故障恢复 |
| [开放 API 文档](doc/API.md) | 接入快捷指令、Home Assistant 与其他自动化工具 |
| [开发与发布指南](doc/DEVELOPMENT.md) | 本地开发、测试、镜像构建与版本发布 |
| [更新日志与升级说明](CHANGELOG.md) | 各版本变化与迁移注意事项 |

## 致谢与开源协议

- 家庭点菜功能基于 [GanCook](https://github.com/Gloridust/GanCook) 提交 `03bd9b5cc1562f120c26abb53f62bec3ae64460a`。保留 [MIT License](LICENSE)。更多功能见[上游说明](doc/GanCook.md)和 [API 文档](doc/API.md)，部署以本页为准。
- 图文来自 [king-jingxiang/HowToCook](https://github.com/king-jingxiang/HowToCook/tree/5eacdadecac3708c3ec59aa2bcd32aaaa804e22e)，保留 [MIT 授权](public/HowToCook-LICENSE.txt)。原始文字菜谱来自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)，见[原始许可](public/HowToCook-original-LICENSE.txt)。
