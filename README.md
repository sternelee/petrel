# petrel — magpie 兼容的云端 LLM 网关

基于 **Hono + Cloudflare Workers** 实现的云端版 [magpie](https://usemagpie.ai/zh/) 网关：支持供应商、多密钥路由与故障切换、四种 API 协议互转、网关密钥与用量统计、可逆脱敏、管理控制台，并兼容 magpie / OpenCode 插件（在仓库中安装后随 Worker **一起打包部署**）。

## 功能总览

| 模块 | 能力 |
| --- | --- |
| **供应商 (Providers)** | 完整同步 magpie `internal/provider/presets.go` 的 **73 个预设供应商**（40 厂商直连 + 24 聚合中转 + 8 本地服务 + 1 远程网关），按类别分组选择并添加供应商采用与 magpie 一致的原地 `#addSheet` 面板（厂商/中转/本机/远程分组的无边框 tile 网格、已添加绿色小点、全球/中国站合并磁贴、单搜索框实时过滤、直接粘贴 curl / 环境变量片段识别地址与密钥、Import/Export JSON），点击磁贴后编辑器作为弹窗叠在面板之上；支持 Region 套餐/区域切换（如智谱 Coding Plan / 按量付费）、多密钥与供应商详情编辑器；支持从上游 `/models` 拉取模型（无预置模型时创建后自动拉取、勾选保留、模式自动勾选）及模型分类/每系最新/仅看用量筛选 |
| **路由 (Routing)** | 路由组设计、策略与编辑器对齐 magpie：支持 `note`/`listedAs`/`match` 动态模式成员/`off` 组内停用成员/`weights` 成员权重/`first` 置顶/`rules` 条件规则/`firstToken` 首块超时切换/`patience` 耐心重试/`context`·`output` 窗口展示/`unlists` 成员隐藏/`redact` 组级脱敏；内置全部 **15 种 magpie 策略**（额度优先、按顺序、用到耗尽、到期前先用完、轮流、最少使用、到期前分配、免费优先、速度优先、最便宜优先、免费按到期、先免费再便宜、小上下文优先、按权重、手动指定）及插件 `<plugin>/<name>` 策略；`Affinity` 会话保持（Auto/Session/Turn/Off/Strict + `noReroute`）经 KV 跨实例粘性；`group/<id>` 与 `group/<listedAs>` 均可路由，并支持 `X-Petrel-Account` pin |
| **网关 (Gateway)** | `POST /v1/chat/completions`、`POST /v1/responses`、`POST /v1/messages`、`POST /v1beta/models/<model>:streamGenerateContent` / `:generateContent`；协议间双向互转（含工具调用、推理内容、流式 SSE 与用量提取）；网关密钥支持模型白名单通配符、RPM 限速、Token 配额与强制脱敏 |
| **用量 (Usage)** | 对齐 magpie Usage 页（概览与额度 / 调用记录双页签 + 今天/近 7 天/近 30 天周期切换 + 隐藏账号截图打码）：顶部**额度 Allowances 卡片墙**实时运行插件 `auth.usage` 钩子展示套餐进度条、余额钱包、重置倒计时、`aside` 不计路由标记、`marker` 标记线、套餐到期与错误/重新登录提示，并支持卡片 `auth.action` 按钮操作与一键全部签到；API Key 供应商卡片显示本地周期 Token/调用/花费及可选 `balanceUrl` 余额和 `tokenBudget` 预算；下方有汇总卡片和按供应商/模型/网关密钥的花费分布图。D1 持久化每次调用的 Token、成本、耗时、TTFT 与状态 |
| **脱敏 (Redaction)** | 发送上游前将密钥（`sk-*`、GitHub token、AWS AK、JWT、私钥、密码字段等）及个人敏感信息（邮箱、手机号、IP、身份证、银行卡）替换为确定性占位符 `{{KIND_xxxxxxxx}}`；非流式与流式响应自动还原（支持跨 chunk 占位符）；支持自定义敏感词、白名单与自定义正则规则，可按网关密钥强制开启 |
| **管理 (Management)** | 内置 Web 控制台 `GET /admin`（采用 **Hono JSX + Tailwind CSS** 构建，样式在构建期内联、零外部 CDN 依赖，视觉与交互对齐 magpie 桌面端：Mac 风格分组侧栏、浅/深/跟随系统主题、药丸分段开关、macOS 拨动开关、浮层弹窗与 toast 通知；覆盖概览、供应商、路由组、网关密钥、用量、脱敏、插件、MCP 工具、每日签到）与完整 REST API（`/api/*`，Bearer `ADMIN_TOKEN` 保护） |
| **缓存 (Cache)** | 管理控制台读接口双层短时缓存：Hono 中间件对 `GET /api/*` 与 `/v1/models*` 按路径 TTL（预设 5 分钟、group-meta 2 分钟、用量 6 秒、概览/供应商 5 秒等，按 Authorization 哈希隔离，任意写请求前后清空）缓存 200 响应并附带 `x-petrel-cache` 命中头；浏览器端 `api()` 同样做 GET 缓存与并发去重，写操作或切换令牌立即失效；顶栏「刷新」与用量页「刷新额度」等强制绕过缓存（`Cache-Control: no-cache`）取最新数据 |
| **插件 (Plugins)** | 构建期将 `plugins/` 目录与 `plugins/plugins.json` 中的插件静态打包进 Worker bundle，支持供应商插件（`config` / `auth.loader` / `auth.usage` / `auth.refresh` / `provider.models` / `chat.headers`）、网关中间件（`onRequest` / `onAccount` / `onProvider` / `onEvent` / `onResponse`）、异步请求钩子（`*.hooks`）以及路由策略与 `onUsage`、插件 `tool` 工具经 MCP（HTTP/SSE）暴露、`auth.checkin` 每日自动签到 |

## ChatGPT / Claude 订阅 OAuth 登录

支持不使用 API Key、直接用订阅套餐账号登录并加入网关（自动获取 OAuth Token、到期前自动用 refresh_token 续期并落库 D1；多账号重复授权可自动汇入同一供应商形成账号池）：

- **ChatGPT Plus / Pro（Codex）**：支持**设备码登录**（推荐，打开 `auth.openai.com/codex/device` 输入验证码，页面自动轮询完成，无需本地回调端口）或**浏览器授权码登录**（回跳到 `localhost:1455/auth/callback` 后复制完整地址栏 URL 粘贴回来）。网关自动以 Codex Responses 协议连接 `https://chatgpt.com/backend-api/codex/responses`，带上 `chatgpt-account-id`、`originator: codex_cli_rs` 等官方客户端头并适配请求体。
- **Claude Pro / Max（Claude Code）**：浏览器 PKCE 授权（`code#state` 授权码或完整回调链接粘贴均可，自动校验 `state`）。网关自动携带 Bearer OAuth Token、`anthropic-beta: claude-code-20250219,oauth-2025-04-20` 与 Claude Code 身份 / billing system 块连接 Anthropic Messages。
- 入口：控制台「供应商」页右上角「订阅授权登录」或「+ 添加供应商 → 订阅授权」区；登录后在「用量」页的 Allowances 中自动显示 ChatGPT 5 小时 / 7 天窗口和 Claude 5 小时 / 7 天窗口额度（支持过期一键重新授权），模型列表可通过「获取模型」实时拉取订阅可用模型。

管理接口：`GET /api/oauth/presets`、`POST /api/oauth/start`、`POST /api/oauth/poll`（设备码轮询）、`POST /api/oauth/complete`（粘贴授权码完成）。

## 本地开发

1. 安装依赖（使用 bun，仓库带 `bun.lock`）：

   ```bash
   bun install
   ```

2. 本地 secrets：`.dev.vars` 中已默认设置 `ADMIN_TOKEN=petrel-admin`（示例见 `.dev.vars.example`）。
3. 声明在 `cloudflare.config.ts` 中的绑定：`DB`（D1）、`KV`（KV）、`ADMIN_TOKEN`（secret）。数据库表会在首次访问时自动创建（`CREATE TABLE IF NOT EXISTS`），无需手工迁移。
4. 启动本地开发（给人用）：`bun run dev`。检查代码可用 Hono CLI：

   ```bash
   npx hono request /healthz
   npx hono request /api/overview -H "authorization: Bearer petrel-admin"
   bun run typecheck
   bun test
   bun run build
   ```

## 客户端接入

```bash
# OpenAI 兼容客户端
export OPENAI_BASE_URL="https://<your-worker-domain>/v1"
export OPENAI_API_KEY="petrel"   # 未创建网关密钥前的默认 key；创建网关密钥后改用 mgmt_ 开头签发的密钥

# Claude Code / Anthropic 兼容客户端
export ANTHROPIC_BASE_URL="https://<your-worker-domain>"
export ANTHROPIC_API_KEY="petrel"
```

创建网关密钥后，默认口令 `petrel` 失效，客户端必须使用 `/admin`「网关密钥」页签发的 `ptl_...` 密钥。

## 插件安装与一起打包部署

详细说明见 [plugins/README.md](plugins/README.md)。简要流程：

```bash
# 方式 A：文件夹插件放进 plugins/ 目录（自动发现）
cp -r /path/to/opencode-acme-auth ./plugins/

# 方式 B：npm / git 插件装进 node_modules，并在 plugins/plugins.json 里声明
bun add opencode-acme-auth
# plugins/plugins.json: { "plugins": [{ "spec": "opencode-acme-auth" }] }

bun run build    # Vite 插件静态 import 插件模块，打进 Worker bundle
bun run deploy   # 部署到 Cloudflare
```

- 插件登录：在 `/admin`「插件」页输入插件供应商 id 和 API Key，或调用 `POST /api/plugins/<pid>/login`；支持 OAuth（auto 后台轮询 / code 回调）与 `auth.refresh` 自动续期。
- 插件配额：网关接口 `GET /v1/petrel/quotas`，或管理接口 `GET /api/plugins/quotas`（运行 `auth.usage` 钩子）。
- 账号列表与 pin：网关接口 `GET /v1/petrel/accounts?models=1`，配合请求头 `X-Petrel-Account: <pin>` 指定账号。

## 主要 API 一览

**网关数据面（Bearer 网关密钥或 `ptl_...`）**
- `POST /v1/chat/completions`、`POST /v1/responses`、`POST /v1/messages`、`POST /v1beta/models/*`
- 媒体 / 检索（按模型类型自动选路，支持 `group/<id>`、多账号容灾、OAuth 订阅与用量统计）：
  - `POST /v1/images/generations`、`POST /v1/images/edits`（图像模型，multipart 原样转发）
  - `POST /v1/audio/transcriptions`、`POST /v1/audio/translations`（语音转文字，multipart）
  - `POST /v1/audio/speech`（语音合成，二进制音频透传）
  - `POST /v1/embeddings`、`POST /v1/rerank`（嵌入 / 重排）
  - `POST /v1/videos`、`GET /v1/videos/:id`、`GET /v1/videos/:id/content`（视频模型：MiniMax H3 任务式适配，其他 OpenAI 兼容供应商透明转发）
- `GET /v1/models`（默认仅列对话模型；`?kind=image|speech|transcription|embedding|rerank|video|chat` 过滤，`?kind=all` 列全部；返回 `kind`、`native_endpoints` 与积分倍率 `rate`/`rateWas`）、`GET /v1/models/<id>`、`GET /v1/petrel/accounts`、`GET /v1/petrel/quotas`

**OpenRouter 图像模型**：OpenRouter 的 `/models` 只列文本对话模型，petrel 对齐 magpie `PublicCatalogs` 在拉取模型时额外请求 `https://openrouter.ai/api/v1/models?output_modalities=image`，把纯图像模型（FLUX、Seedream、GPT Image、Riverflow、Recraft 等）以 `image` 类型并入模型列表；同时解析 `architecture.input_modalities/output_modalities` 到模型模态（能同时输出图像的聊天模型如 Gemini Image 会显示 image 标签并可在 `/v1/images/generations` 直接调用）。调用 OpenRouter 图像模型时自动转换到其专用 `POST /api/v1/images`（`aspect_ratio`/`resolution`/`input_references`，支持 multipart 编辑请求转 JSON）。`/v1/images/generations` 也支持直接使用含 `/` 的裸模型 ID（如 `black-forest-labs/flux-3-1-image`）。

**MiniMax 媒体模型**：MiniMax 的 `/v1/models` 只返回对话模型，petrel 对齐 magpie 为 MiniMax API Key 供应商（`api.minimax.io` / `api.minimaxi.com` / `api.minimax.cn`）自动补全固定媒体模型并在模型列表中按类型分类显示：图像模型 `image-01`、`image-01-live`（调用时自动转换为 MiniMax 原生 `/v1/image_generation` 请求并转换响应）、`MiniMax-H3-Image`、`MiniMax-H3-Image-Highspeed`（OpenAI 兼容 `/v1/images/generations`、`/v1/images/edits`）；视频模型 `MiniMax-H3`、`MiniMax-H3-Highspeed`、`MiniMax-H3-Lite`、`MiniMax-H3-Max`（自动适配 `/v2/video_generation` 与查询接口）。对话端点不会把图像/视频模型当作聊天模型使用。

模型类型（`kind`）对齐 magpie：在供应商编辑器模型列表的右键菜单「类型：…」或「模型设置」中可把任意模型标记为 图像模型 / 视频模型 / 语音合成 / 语音转文字 / 嵌入模型 / 重排模型（留空为自动按模型 ID/模态推断，如 `gpt-image-1`、`whisper-1`、`tts-1`、`text-embedding-3-*` 等）。被标记/推断为媒体类型的模型会显示类型标签，并在对应端点上被自动选中；不指定 `model` 时使用第一个可用的该类型模型，指定 `provider/model` 或 `group/<id>` 时只接受该类型的成员。模型列表同时显示积分倍率标签（如 Factory 的 `4×`、`1.6×`，折扣时原价划线显示）。

**管理面（`/api/*`，Bearer `ADMIN_TOKEN`）**
- 供应商：`GET/POST /api/providers`、`PUT/DELETE /api/providers/:id`、`POST /api/providers/:id/test`、`GET /api/providers/presets`
- 供应商密钥：`GET/POST /api/providers/:id/keys`、`PUT/DELETE /api/keys/:keyId`
- 路由组：`GET/POST /api/groups`、`PUT/DELETE /api/groups/:id`、`GET /api/routing/preview?model=...`
- 网关密钥：`GET/POST /api/gateway-keys`、`PUT/DELETE /api/gateway-keys/:id`
- 用量：`GET /api/usage?period=today|24h|7d|30d`
- 脱敏：`GET/PUT /api/redact`、`POST /api/redact/preview`
- 插件：`GET /api/plugins`、`PUT /api/plugins/:name`（`{off, options}`）、`POST /api/plugins/:pid/login`、`GET /api/plugins/quotas`

## 部署到 Cloudflare

项目使用 `cf` CLI（非 wrangler）。`cloudflare.config.ts` 已用 `bindings.d1()` / `bindings.kv()` 声明本地绑定。部署前建议在 Cloudflare 侧绑定正式的 D1 数据库与 KV namespace（参照 `npx cf --help` 中 bindings/资源相关命令），并设置生产 secret：

```bash
# 设置线上管理密钥（或使用 cf secret 相关子命令，运行 npx cf --help 查看）
npx cf secret put ADMIN_TOKEN

bun run typecheck
bun run deploy
```

## Workers 环境限制说明

- 插件代码会被静态打包进 Worker bundle，因此插件需兼容 Web 标准运行时（`fetch`、`Response`、`Headers` 等），不能依赖 Node `fs`/`child_process` 或 Bun 子进程。纯中间件（`*.middleware.js`）和纯请求转换/路由策略类插件兼容性最好；供应商插件中依赖 OAuth 设备码/浏览器流程的插件在云端回调可达性取决于厂商配置。
- 冷却、轮询计数、RPM 限速当前保存在 D1 与 isolate 内存中，多地域高并发下为尽力一致性（适合个人/团队网关场景）。

## MCP 工具端点（仅 HTTP / SSE 协议）

插件通过 OpenCode `tool` 钩子提供的工具会自动汇总为 MCP 工具（工具名为 `<插件短名>_<工具名>`），无需额外配置。支持两种标准 HTTP/SSE 传输（不支持、也不需要 stdio）：

| 传输方式 | 接入地址 | 用法 |
| --- | --- | --- |
| **Streamable HTTP** | `POST /mcp/petrel/tools`（另支持 `/mcp/tools`） | 单端点 POST JSON-RPC（支持 `initialize`、`ping`、`tools/list`、`tools/call`），默认返回 JSON，客户端仅 `Accept: text/event-stream` 时自动以 SSE 格式返回；`GET` 打开服务端 SSE 长连接，`DELETE` 关闭会话（无状态兼容） |
| **经典 HTTP+SSE** | `GET /mcp/petrel/tools/sse` + `POST /mcp/petrel/tools/messages?sessionId=...` | `GET /sse` 保持 SSE 流并下发 `event: endpoint`；客户端把 JSON-RPC 消息 POST 到该 `endpoint`，服务端回 `202 Accepted` 并把 JSON-RPC 响应通过 SSE 流实时推送（跨 isolate 通过 D1 `mcp_outbox` 可靠中转） |

- **鉴权**：与网关数据面一致，支持 `Authorization: Bearer <网关密钥>`、`x-api-key` 请求头，或 `?key=<网关密钥>` 查询参数（便于无法自定义 header 的 SSE 客户端）。
- **参数与执行**：支持 zod（v3/v4）、zod raw shape 和原生 JSON Schema 参数声明；执行前校验类型和必填参数，错误会明确指出哪个参数不合法。插件 `execute(args, ctx)` 中 `ctx.abort` 提供 `AbortSignal`，单次执行超时上限 120 秒。返回纯文本、`{output, content}`（含 base64 图片块）等都会自动转换为标准 MCP `content` 块。
- **客户端接入示例**：
  ```bash
  claude mcp add --transport http petrel-tools https://<your-domain>/mcp/petrel/tools --header "Authorization: Bearer petrel"
  # 或 HTTP+SSE：
  claude mcp add --transport sse petrel-tools https://<your-domain>/mcp/petrel/tools/sse --header "Authorization: Bearer petrel"
  ```
- 管理接口 `GET /api/mcp-tools` 列出所有已暴露工具及地址；控制台「MCP 工具」页可一键复制地址。

## 每日自动签到

针对实现了 `auth.checkin` 钩子的插件账号：

- **定时触发**：`cloudflare.config.ts` 已声明 Cron Trigger `13 * * * *`（每小时第 13 分钟），Worker `scheduled` 处理器运行 `runScheduledCheckins`。
- **北京时间日粒度与幂等**：按北京时间（UTC+8）日期记录 `lastCheckinDate`；当天已得到终结结果（`claimed`、`done`、`ineligible`、`inactive`、`captcha`、`action_required`）的账号自动跳过，不会重复领取。`failed` 的账号在当天后续 Cron 触发时自动重试（每天最多 4 次尝试）。
- **账号范围与开关**：默认开启且覆盖所有带签到钩子的已登录启用账号；可通过设置排除特定供应商或单个账号。签到前会自动执行 OAuth `auth.refresh` 续期，钩子内 `client.auth.set` 续期的 token 也会写回 D1。
- **管理接口与页面**：
  - `GET /api/checkin` / `PUT /api/checkin`：查看或修改 `{ enabled, disabledProviders, accountOverrides }` 及最近签到状态、上次运行汇总。
  - `POST /api/checkin/run`（body `{ "force": true, "provider"?: "..." }`）：立即执行一轮签到并返回各账号结果；`force: false` 则按幂等规则只跑当天未成功的账号。
  - `POST /api/plugins/:pid/accounts/:keyId/checkin`：对指定单个账号立即签到（结果同样写入账号元数据并在控制台展示）。
  - 控制台新增「每日签到」页签：一键开关、立即全签/单签、查看积分与连续天数结果。

## AI 品牌图标（@lobehub/icons）

界面接入了官方 [@lobehub/icons](https://icons.lobehub.com/)（按官方 `skills.md` 文档选取 `OpenAI`、`Anthropic`、`Zhipu`、`DeepSeek`、`Claude` 等 47 个品牌导出的 `Mono` / `Color` 组件及 `colorPrimary`）。由于本项目使用 Hono JSX（非 React）且客户端为纯 JS 渲染，采用**构建期预渲染 SVG**方案：运行 `bun run build:icons`（`scripts/build-brand-icons.mjs`）用 `react-dom/server` 将品牌组件渲染为内联 SVG 字符串写入 `src/ui/brand-icons.ts`，运行时不依赖 React，也不向外部 CDN 发起图标请求。

- 供应商卡片与编辑器头部显示品牌 Logo 卡片；模型 chips 内嵌对应模型品牌小图标（如 GLM 模型自动匹配智谱 Logo）；快速添加预设旁实时预览所选预设图标。
- 未匹配到已知品牌的自定义供应商自动回退到字母色块图标。
- 服务端 Hono JSX 组件 `<BrandIcon name="Zhipu" size={20} />`（[src/ui/components.tsx](src/ui/components.tsx)）也可直接输出内联 SVG。

> 提示：本地预设（Ollama、LM Studio 等）默认 `localhost` 地址在 Cloudflare Workers 上指向 Worker 自身，生产使用请将其 Base URL 改为公网或隧道（如 Cloudflare Tunnel）可达地址。
