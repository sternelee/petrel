# 在 petrel 中安装与打包 magpie 插件

petrel 在**构建期（Vite / esbuild）**把插件静态打包进 Cloudflare Worker bundle。运行时不依赖 Bun 子进程、不访问文件系统，也不使用 `eval` / `new Function`。

## 安装方式

### 1. 文件夹插件（就地加载）
把整个插件目录复制到本目录 `plugins/` 下，例如 `plugins/opencode-acme-auth/`。
petrel 会自动发现 `plugins/` 下的子目录和 `*.middleware.js` / `*.gateway.js` / `*.hooks.ts` 文件。

### 2. npm 包或 git 包
在项目根目录（或 `plugins/` 目录）安装包：

```bash
bun add opencode-acme-auth
# 或 git 仓库
bun add github:owner/repo
```

然后在 `plugins/plugins.json` 中声明（也可不写裸包名则需在 plugins.json 中列出）：

```json
{
  "plugins": [
    { "spec": "opencode-acme-auth", "off": false, "options": { "region": "global" } },
    { "spec": "./my-local-plugin" },
    { "spec": "./policy.middleware.js", "options": { "blocked": ["foo"] } }
  ]
}
```

### 3. 入口识别（与 magpie 文档一致）
- 供应商插件入口：`package.json` 的 `exports["./server"]` → `main` → `exports["."]` → `index.ts/tsx/js/mjs/cjs`
- 中间件：`package.json` 的 `magpie.middleware`，或文件名含 `.middleware.js/.mjs`
- 路由策略与用量：`magpie.gateway` 或 `*.gateway.js`（导出 `strategies`、`onUsage`）
- 异步网关钩子：`magpie.hooks` 或 `*.hooks.js/ts/mjs`（导出 `onRequest(body, ctx)` / `onResponse`）

## 部署

修改插件文件或 `plugins.json` 后，重新执行构建与部署即可把最新插件一起打包：

```bash
bun run build
bun run deploy
```

启用/停用开关和插件 `options` 也可以在 `/admin` 控制台的「插件」页在线修改（保存在 D1，运行时动态生效，无需重新部署）。修改插件源码本身才需要重新打包。

## Workers 运行时注意事项

- 插件代码会在 Cloudflare Workers（workerd）中执行，需使用标准 `fetch`、`Headers`、`Response`、`crypto` 等 Web API；依赖 Node `fs`、`child_process`、Bun shell 的插件不适用于无服务器环境。
- OAuth `method: "auto"` 的设备码轮询会通过 Worker 的 `waitUntil` 在后台完成并写回 D1；`method: "code"` 返回 `loginId` 后，调用 `POST /api/plugins/login/<loginId>/complete` 传入 `{ "code": "..." }` 完成登录。
- 示例插件见 `examples/` 子目录（默认不加载；把示例目录直接复制到 `plugins/` 下即可加载测试）。

## 已实测验证的社区供应商插件示例

仓库已通过 npm 安装 `@magpie-community/opencode-factory-auth`（`bun add @magpie-community/opencode-factory-auth`）并在 `plugins/plugins.json` 中声明为 `{ "spec": "@magpie-community/opencode-factory-auth" }`，执行 `bun run build` 即随 Worker 一起打包。在 `/admin`「插件」页或调用 `POST /api/plugins/factory/login`（body `{"method": 1, "key": "fk-..."}` 走 API Key 方式；`method: 0` 为设备码 OAuth 自动轮询）登录后即可通过 `factory/<model>` 调用其 77 个模型。

验证中确认并加固的兼容要点（适用于其他社区 OpenCode 插件）：

1. **入口优先级**：严格按 magpie 的 `exports["./server"]` → `main` → `exports["."]` 顺序加载。Factory 包的 `main`（`./opencode.mjs`）是 OpenCode 1.x / magpie 入口；`exports["."]`（`./opencode2.mjs`）是给 OpenCode 2.x 的适配层（顶层用 `readFileSync` 读包信息），不能误选后者。
2. **`nodejs_compat` 标志**：`cloudflare.config.ts` 已声明 `compatibilityFlags: ['nodejs_compat']`，使插件里的 `node:crypto`（同步 `createHash` 生成会话哈希）、`node:http`（`STATUS_CODES`）与 `Buffer` 在 workerd 可用；读取本地 JSON 的 `readFileSync` 在 Workers 抛错时会走插件自身的 try/catch 默认回退（若有插件强依赖 `node:fs` 且不做兜底，需先改造成静态 JSON import）。
3. **OpenCode `Model.api` 对象格式**：`provider.models` 钩子返回的模型使用 OpenCode `Model` 结构（`api: { id, url, npm }`），而 `config` 钩子的模型使用 `provider: { npm, api }` 结构；petrel 的 `modelWire()` 同时解析这两种结构来决定协议转换目标、`Base URL` 和上游模型 ID。
4. **凭证刷新与并发锁**：支持 `client.auth.set({ path, body })`（单对象参数）、`client.auth.lock` 按账号串行化互斥锁；loader 缓存按账号共享可变 `auth` 持有者，避免续期后缓存闭包持有旧 token；`magpie.option` 实现为兼容 `(key)` / `(provider, key)` 两种签名的函数，并向 `chat.headers` 传入稳定会话 `sessionID`。
