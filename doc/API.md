# 饭搭子 GoEat 开放 API（v1）

让 AI 助手、iOS 快捷指令、Home Assistant / n8n 或你自己的脚本读写饭搭子 GoEat：加菜谱、开饭局、点菜、记库存、要推荐。

## 鉴权

1. 登录后进入 **我的 → 开放 API**，填个用途点「生成令牌」。令牌形如 `ge_xxxxxxxx…`（同时兼容历史 `gck_` 前缀令牌），**只显示一次**，请立即保存。
2. 每个请求带上请求头（二选一）：

   ```
   Authorization: Bearer ge_xxxxxxxx
   X-API-Key: ge_xxxxxxxx
   ```

令牌默认拥有与创建者**相同的读写权限**（例如只有菜品创建者或管理员能修改菜品内容），以创建者的身份点菜。创建时也可选择 **只读（`read`）** 权限（仅放行 `GET` 请求，写操作返回 `403 tokenReadOnly`）以及 **有效期**（永不过期 / 7 / 30 / 90 / 365 天，过期后返回 `401 unauthorized`）。不用了随时在同一页面吊销。

## 约定

- 基础地址：`http(s)://<你的地址>/api/v1`
- 请求和响应都是 JSON（`Content-Type: application/json`）。查询参数里有中文时请做 URL 编码（`curl -G --data-urlencode 'q=红烧'`）。
- 成功：`{ "data": ... }`；失败：`{ "error": { "code": "...", "message": "..." } }`，并带相应 HTTP 状态码（400 / 401 / 403 / 404 / 409 / 422 / 429 / 500）。
- 时间戳为 Unix 秒；`date` 为家庭时区下的 `YYYY-MM-DD`，`diningTime` / `deadline` 入参为 `HH:MM`。
- 图片地址（`imageUrl`）是相对路径，如 `/api/uploads/dishes/xxx.webp`。

## 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/me` | 令牌对应的成员与家庭信息 |
| GET | `/dishes` | 菜品列表，`?q=` 搜索、`?tag=` 分类、`?status=active\|archived\|all` |
| POST | `/dishes` | 新建菜品 |
| GET | `/dishes/:id` | 菜品详情 |
| PATCH | `/dishes/:id` | 修改菜品（部分字段） |
| DELETE | `/dishes/:id` | 删除菜品（点过的菜只下架，保留历史） |
| GET | `/meals` | 进行中的饭局；`?status=history&limit=20` 看历史 |
| POST | `/meals` | 开一顿饭局 |
| GET | `/meals/:id` | 饭局详情：按菜汇总的点菜人名单、评价 |
| PATCH | `/meals/:id` | 认领/取消掌勺、切换饭局状态 |
| POST | `/meals/:id/orders` | 点菜 / 取消 |
| POST | `/meals/:id/recommend` | 智能配一桌（只推荐，不下单） |
| GET | `/meals/:id/shopping` | 饭局采购清单（自动扣除库存、含分组与勾选状态） |
| PATCH | `/meals/:id/shopping` | 更新采购清单（新增手动项、勾选、忽略、标记常备品） |
| GET | `/pantry` | 家里库存（快过期的在前） |
| POST | `/pantry` | 新增库存 |
| PATCH | `/pantry/:id` | 修改库存（部分字段） |
| DELETE | `/pantry/:id` | 删除库存 |

## 示例

```bash
TOKEN=ge_xxxxxxxx
BASE=http://nas.local:3000/api/v1
```

### 分页读取菜品

`GET /dishes` 默认返回所有匹配的菜品和完整做法，响应仍为 `{ "data": [...] }`。菜品按创建时间倒序排列，同一秒创建的菜品按 ID 倒序排列。

| 可选参数 | 作用 |
|---|---|
| `limit` | 开启分页，每页 1 至 100 条。超出范围或非整数返回 HTTP 400 和 `limitInvalid`。 |
| `before` | 原样传入上一页的 `nextBefore`，省略 `limit` 时每页 30 条。无效游标返回 HTTP 400 和 `beforeInvalid`。 |
| `detail=brief` | 省略 `instructions`。查看做法时可单独请求 `GET /dishes/:id`。 |

以下示例获取第一批 20 道菜，省略做法正文。

```bash
curl -G "$BASE/dishes" -H "Authorization: Bearer $TOKEN" \
  --data-urlencode 'limit=20' --data-urlencode 'detail=brief'
```

分页响应在 `data` 同级返回 `hasMore` 和 `nextBefore`。当 `hasMore` 为 `true` 时，在相同请求上添加 `--data-urlencode "before=$NEXT_BEFORE"`，其中 `NEXT_BEFORE` 是上一页返回的游标。翻页时保持 `q`、`tag` 和 `status` 不变。末页的 `hasMore` 为 `false`，`nextBefore` 为 `null`。

### 加一道菜（AI 帮你整理好菜谱后直接写入）

```bash
curl -X POST $BASE/dishes \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{
    "name": "红烧肉",
    "description": "肥而不腻，下饭神器",
    "instructions": ["五花肉切块冷水下锅焯水", "小火炒糖色", "加料酒生抽老抽和热水，小火炖 1 小时", "大火收汁"],
    "tags": ["荤菜", "家常"],
    "imageUrl": "https://example.com/hongshaorou.jpg"
  }'
```

字段：`name` 必填（≤30 字）；`description` ≤200 字；`instructions` 可以是字符串，也可以是步骤数组（会自动编号）；`tags` 数组或逗号分隔字符串，最多 6 个；`imageUrl` 可选，服务端会下载并压缩成 WebP（仅公网 http/https 图片，≤5MB）。

图文菜谱在 v1 接口中以可读的 `instructions` 返回。通过 PATCH 修改这段文字会将菜品切换到普通文字模式。只修改其他字段或原样回传做法时，保留已有图文数据。要转移可编辑的图文菜谱，请使用菜品库的菜单导出和导入。

`PATCH /dishes/:id` 接受同样的字段（只传要改的），另外可传 `"status": "active" | "archived"` 上下架。

`DELETE /dishes/:id` 成功返回 `{ "data": { "archived": true } }` 表示菜品曾被点过，仅下架并保留历史。若已实际删除，`archived` 为 `false`。

### 分页读取历史饭局

`GET /meals?status=history&limit=20` 按开饭时间、饭局 ID 降序返回已完成或已取消且有人点菜的饭局。`limit` 默认为 20，超过 50 按 50 处理。非正整数或空值返回 `400 limitInvalid`。

响应格式为 `{ "data": [...], "hasMore": true, "nextBefore": "1795257000:meal_42" }`。有下一页时，将游标原样作为 `before=<diningTime>:<id>` 传入，例如 `GET /meals?status=history&limit=20&before=1795257000:meal_42`。时间为 Unix 秒，游标格式无效返回 `400 beforeInvalid`。末页的 `hasMore` 为 `false`，`nextBefore` 为 `null`。

### 开饭局 & 点菜

```bash
# 开一顿晚饭
curl -X POST $BASE/meals -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"mealType":"dinner","date":"2026-11-21","diningTime":"18:30","deadline":"16:30","title":"周六晚饭"}'

# 点 1 份某道菜（quantity 为 0 即取消）
curl -X POST $BASE/meals/<mealId>/orders -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"dishId":"<dishId>","note":"少辣"}'

# 一次点上多道（每道菜共用同一条备注）
curl -X POST $BASE/meals/<mealId>/orders -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"dishIds":["<dishId1>","<dishId2>"],"note":"少盐"}'
```

同一饭局中，多人点同一道菜只计一份。饭局详情中每道菜的 `total` 固定为 1，`orders` 列出所有点菜成员，其中的 `quantity` 表示该成员已选中，不应相加。取消仅移除本人的选择。单道点菜的 `quantity` 默认为 1，只接受数字 `1`（点菜）或 `0`（取消），其他值返回 `400 orderQuantityInvalid`。点菜截止后再点会返回 `409 orderClosed`。

批量点菜的 `dishIds` 按提交顺序去重，最多处理前 20 道，跳过不存在或已下架的菜，返回的 `data.added` 仅统计新增记录。

单道和批量点菜均可传 `note` 字符串，清洗前最多 50 个 UTF-16 代码单元，类型或长度不符返回 `400 noteInvalid`。连续空白合并为空格，去掉首尾空白。已点菜时，省略备注保留原值，传空白字符串清空本人备注。`GET /meals/:id` 的 `data.dishes[].orders[]` 包含 `userId`、`userName`、`quantity` 和 `note`，无备注时 `note` 为 `null`。

### 认领掌勺与切换饭局状态

```bash
# 认领掌勺并提前截止进入做饭中
curl -X PATCH $BASE/meals/<mealId> \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"cook":"me","status":"cooking"}'

# 取消掌勺（仅当前掌勺人或管理员可取消）
curl -X PATCH $BASE/meals/<mealId> \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"cook":null}'
```

字段：`cook` 为 `"me"`（认领/接管掌勺）或 `null`（取消掌勺）；`status` 为 `ordering` / `cooking` / `done` / `cancelled`（仅掌勺人、创建者或管理员可改，切换回 `ordering` 需未过开饭时间）。同时传入 `cook` 与 `status` 时在同一事务中先后生效。

### 采购清单（快捷指令 / Home Assistant 同步买菜）

```bash
# 读取本顿饭的采购清单
curl $BASE/meals/<mealId>/shopping -H "Authorization: Bearer $TOKEN"

# 补充一项手动采购项
curl -X PATCH $BASE/meals/<mealId>/shopping \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"add","label":"牛奶 2 盒"}'

# 勾选已买（action 可为 open | checked | hidden | auto）
curl -X PATCH $BASE/meals/<mealId>/shopping \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"checked","key":"<itemKey>"}'

# 标记或取消家庭常备品
curl -X PATCH $BASE/meals/<mealId>/shopping \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"staple","name":"大蒜","enabled":true}'
```

若家庭设置关闭了采购清单返回 `403 shoppingDisabled`；已取消的饭局返回 `409 mealCancelled`。GET 与 PATCH 成功均返回最新清单，`data` 顶层含 `mealId`、`missing`（未解析出食材的菜名数组）和 `items`。每条记录包含 `key`、`name`、`section`（`food` / `aromatics` / `manual` / `stocked` / `staples` / `hidden`）、`state`、`amount`、`need`、`unit`、`manual`、`stock`（匹配的库存用量数组），以及以下字段。

- `staple` 表示家庭常备品。
- `shortage` 表示匹配的库存已耗尽或数量不足。
- `uncertain` 表示用量或库存抵扣存在不确定性，需人工核对。
- `sources` 列出使用该食材的菜名，手动项为空数组。

已入冰箱的项目仍返回 `state: "checked"`。重复提交 `checked` 不会解除入库标记。取消勾选不会扣减库存。请使用最新清单返回的 `key`，不要自行拼接或跨版本复用。

### 今天吃点啥（智能推荐）

```bash
curl -X POST $BASE/meals/<mealId>/recommend -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"plan":{"荤菜":1,"素菜":1,"汤":1},"locale":"zh"}'
```

`POST /meals/:id/recommend` 属于可能产生模型费用的写权限端点。只读令牌返回 `403 tokenReadOnly`。同一服务进程中，同一成员的多个令牌共用并发限制。已有推荐请求进行时返回 `429 recommendBusy`，请等待原请求结束后重试。

`plan` 的键是菜品标签，值是道数；`"__any__"` 表示不限分类。返回：

```json
{
  "data": {
    "picks": [{ "id": "…", "reason": "西红柿快过期了，先用掉" }],
    "summary": "立冬进补，一荤一素一汤",
    "source": "llm",
    "seasonLabel": "立冬 · 冬季",
    "llmFailed": false
  }
}
```

开启文本模型及「智能配餐使用 AI」（家庭管理 → AI 设置）时由模型挑选，否则（或模型失败时）按节气、应季食材、库存与最近吃过的菜打分推荐。拿到 `picks` 后可再调用 `/orders` 下单。

### 库存

```bash
curl -X POST $BASE/pantry -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"name":"鸡蛋","quantity":10,"unit":"个","location":"fridge","expiresOn":"2026-12-01"}'
```

字段：`name` 必填（≤30 字）；`quantity` 可空（0–99999，0 表示用完但保留条目）；`unit` ≤10 字；`location` 为 `fridge`（冷藏）/ `freezer`（冷冻）/ `pantry`（常温）；`expiresOn` 为 `YYYY-MM-DD`；`note` ≤100 字。

## 消息推送的 Webhook 格式

「家庭管理 → 消息推送」里选择「通用 Webhook」时，饭搭子 GoEat 会向你的地址 `POST` 如下 JSON：

```json
{
  "event": "cooking",
  "title": "👩‍🍳 点菜结束：周六晚饭（11/21 晚餐）",
  "text": "掌勺：奶奶，18:30 开饭。要做这些：\n· 红烧肉（爸爸：少辣、妈妈）",
  "link": "https://goeat.example.com/meals/…",
  "family": "我家",
  "meal": { "id": "…", "title": "周六晚饭", "mealType": "dinner", "date": "2026-11-21", "diningTime": "18:30", "deadline": "16:30", "minutesLeft": 0 },
  "cook": "奶奶",
  "dishes": [{ "name": "红烧肉", "total": 1, "people": ["爸爸", "妈妈"], "notes": ["少辣", null] }]
}
```

`dishes[].notes` 与 `people` 按下标一一对应。点菜结束（`cooking`）推送包含与 `text` 一致的备注，无备注或该事件不展示备注时对应位置为 `null`。

`event` 取值：`meal_created`（开局）、`deadline_soon`（截止前 N 分钟，N 可在设置里改）、`cooking`（点菜结束，没人点菜时不推送）、`test`（测试按钮）。
