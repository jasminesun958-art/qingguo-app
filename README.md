# 小猪日记 · 代谢与热量（个人 / 小圈子版）

参考轻果 App 的个人健康小工具：根据基本资料 + 每日运动估算代谢，记录三餐热量与营养，并通过 **iOS 快捷指令** 从 Apple 健康同步每天的步数和运动。

- 前端：单页 PWA（`index.html`），可直接部署到 GitHub Pages / Cloudflare Pages
- 后端：零依赖 Node 小服务（`server/server.js`），存每个用户的步数 / 运动记录
- 数据：前端数据存在浏览器 localStorage；健康数据存在后端 `server/data/db.json`

## 目录结构

```
qingguo-app/
├── index.html            前端 App（PWA）
├── manifest.webmanifest  PWA 清单
├── sw.js                 Service Worker（离线缓存）
├── icons/                图标
├── server/
│   ├── server.js         零依赖 Node 后端
│   ├── package.json
│   └── data/db.json      运行后自动生成
└── README.md
```

## 一、本地跑起来

```bash
# 1. 启动后端
cd server
INVITE_CODE=qingguo node server.js
# → 小猪日记后端已启动: http://localhost:8787

# 2. 另开终端，起一个静态服务器托管前端
cd ..
python3 -m http.server 8080
# → 浏览器打开 http://localhost:8080
```

> 用手机访问电脑上的服务时，把 `localhost` 换成电脑的局域网 IP（如 `http://192.168.1.10:8080`）。

## 二、部署

### 前端（任选其一）

**Cloudflare Pages**
1. 把 `qingguo-app/` 目录（或去掉 `server/`）推到 GitHub 仓库
2. Cloudflare Dashboard → Workers & Pages → Create → Pages → 连接仓库
3. Build command 留空，Build output directory 填 `/`（仓库根目录）
4. 部署完得到一个 `https://xxx.pages.dev` 地址，发朋友即可

**GitHub Pages**
1. 把 `index.html`、`manifest.webmanifest`、`sw.js`、`icons/` 推到仓库（例如 `main` 分支根目录）
2. Settings → Pages → Branch 选 `main` / `/(root)` → Save
3. 地址是 `https://<用户名>.github.io/<仓库名>/`

### 后端（任选其一）

后端需要 Node 18+，只跑一个进程，数据存一个 JSON 文件。

**Railway / Render（免费额度即可）**
- 新建服务，指向 `server/` 目录
- Start command：`node server.js`
- 环境变量：`PORT`（平台会注入）、`INVITE_CODE=你的邀请码`、`CORS_ORIGIN=*`
- 部署后得到 `https://xxx.up.railway.app` 之类的地址

**自己的服务器 / 内网机器**
```bash
cd server
INVITE_CODE=qingguo PORT=8787 CORS_ORIGIN=* node server.js
# 建议配合 systemd / pm2 守护，并用 nginx 或 Caddy 套 HTTPS
```

**只想本机演示**：直接 `node server.js`，手机和电脑连同一个 Wi-Fi，App 里后端地址填 `http://电脑IP:8787`。

> 注意：页面是 HTTPS 时，后端也必须是 HTTPS（否则浏览器会拦截混合内容）。Cloudflare Tunnel / Caddy / 平台自带域名都可以。

## 三、iOS 快捷指令（同步步数 / 运动）

快捷指令会把 Apple 健康里的步数、锻炼 POST 到后端，App 打开时自动拉取。

### 1. 先拿令牌

1. 手机浏览器打开 App 链接 → 「添加到主屏幕」
2. 打开 App → 点首页「步数」卡片 → 进入「健康数据」
3. 填后端地址（如 `https://xxx.up.railway.app`）和邀请码 → 点「领取令牌」
4. 令牌会自动填好，点「测试连接」确认

### 2. 新建快捷指令「小猪日记同步」

| 步骤 | 操作 | 设置 |
|---|---|---|
| 1 | 新建快捷指令，命名「小猪日记同步」 | |
| 2 | 添加「**查找健康样本**」 | 类型选 **步数**；筛选条件：开始日期 **是今天** |
| 3 | 添加「**计算统计数据**」 | 输入为上一步结果；方式选 **求和** |
| 4 | 添加「**获取 URL 内容**」 | URL 见下；方法 GET |
| 5 | 添加「显示结果」 | 可选，方便调试 |

第 4 步的 URL（App 里「健康数据」页底部会直接显示带你令牌的版本）：

```
https://你的后端地址/api/shortcut?token=你的令牌&steps=[步数]
```

把 URL 里的 `[步数]` 删掉，长按输入框 → 选择变量「统计结果」插入。

### 3. 可选：把运动也同步

在 URL 末尾追加 `&workouts=跑步:30`（多个用英文逗号分隔，可带第三项热量 `跑步:30:260`）。

用「查找锻炼」+「重复每一项」拼出这个字符串即可；或者手动在 App「运动」页记录，效果一样。

### 4. 自动化

快捷指令 App → 底部「自动化」→ 新建 → 「**App 被打开时**」→ 选「小猪日记」→ 立即运行 → 选择「小猪日记同步」。

之后每次打开 App 都会自动把当天步数同步到后端，App 再拉下来显示在首页。

### 后端接口速查

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/ping` | 健康检查 |
| POST | `/api/register` | `{invite, name}` → `{token}` |
| GET | `/api/me` | 查当前令牌对应的昵称 |
| GET | `/api/health?from=&to=` | 读健康记录 |
| POST | `/api/health` | `{date, steps, workouts}` 写健康记录 |
| GET | `/api/shortcut?token=&steps=&workouts=` | 快捷指令专用，一行 URL 上报 |

鉴权：`Authorization: Bearer <token>`，或查询参数 `?token=`。

## 四、朋友怎么用

1. 把前端链接发给朋友
2. 把邀请码和后端地址发给他
3. 他打开 App → 健康数据 → 填后端地址 + 邀请码 → 领取令牌
4. 配置自己的快捷指令（同上），每人数据互相独立

## 五、说明

- 步数消耗估算：`步数 × 体重(kg) × 0.0005`（10000 步 ≈ 体重×5 kcal）
- 有步数数据时每日总消耗 = `BMR × 1.2 + 步数消耗 + 运动消耗`；没有步数时用 `BMR × 活动系数`
- 运动消耗：有健康数据里的热量就用它，没有则按 MET × 体重 × 时长估算
- 食物营养值是常见成分表近似值，仅用于个人估算，不构成医疗建议
