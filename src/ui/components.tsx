import { BRAND_ICONS, matchBrandKey } from './brand-icons'
export function Icon({ name, size = 15 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    overview: "M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z",
    providers: "M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5",
    groups: "M4 5h4M4 12h4M4 19h4M10 12h4M18 5h2v14h-2M14 12l4-7M14 12l4 7",
    keys: "M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777Zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4",
    usage: "M4 19V9M10 19V5M16 19v-8M22 19H2",
    shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10ZM9 12l2 2 4-4",
    plugins:
      "M14 7V4a2 2 0 0 0-4 0v3H6a2 2 0 0 0-2 2v4h3a2 2 0 0 1 0 4H4v3a2 2 0 0 0 2 2h4v-3a2 2 0 0 1 4 0v3h4a2 2 0 0 0 2-2v-4h-3a2 2 0 0 1 0-4h3V9a2 2 0 0 0-2-2h-3Z",
    mcp: "M14.7 6.3a4 4 0 0 0-5-5l2.1 2.1-2.8 2.8L6.9 4.1a4 4 0 0 0 5 5l7.2 7.2a2.1 2.1 0 0 1-3 3l-7.2-7.2",
    checkin:
      "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 16l2 2 4-4",
    settings:
      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-2-1.2L14.5 3h-4l-.4 2.6a7.4 7.4 0 0 0-2 1.2l-2.5-1-2 3.4 2.1 1.6a7.4 7.4 0 0 0 0 2.4l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 2 1.2l.4 2.6h4l.4-2.6a7.4 7.4 0 0 0 2-1.2l2.5 1 2-3.4-2.1-1.6c.06-.4.1-.8.1-1.2Z",
    refresh: "M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6",
    sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42",
    moon: "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z",
    monitor: "M2 3h20v14H2zM8 21h8M12 17v4",
    back: "M15 18l-6-6 6-6",
    plus: "M12 5v14M5 12h14",
    search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.35-4.35",
    x: "M18 6 6 18M6 6l12 12",
    chevron: "M9 6l6 6-6 6",
    copy: "M8 8V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-4M4 10h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z",
    external:
      "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] || paths.overview} />
    </svg>
  );
}


export function BrandIcon({ name, size = 20 }: { name: string; size?: number }) {
  const key = BRAND_ICONS[name] ? name : matchBrandKey(name)
  const data = key ? BRAND_ICONS[key] : undefined
  if (!data) return null
  return (
    <span
      class="lobe-icon"
      style={{ width: `${size}px`, height: `${size}px` }}
      title={key || name}
      dangerouslySetInnerHTML={{ __html: data.svg }}
    />
  )
}

export function PetrelLogo() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="30" height="30" rx="8" fill="var(--accent)" />
      <path
        d="M8 19.5c4.2-1.4 7.6-5.2 11.8-8.2 1.6 2.4 1.7 5.3.4 7.4 1.4.5 2.6.2 3.8-.8-.7 2.6-3 4.4-5.8 4.3-2.8-.1-5.1-1.4-7.4-.6l-2.8.6 2.6-2.7c-1.1.2-2.1.2-2.6 0Z"
        fill="#fff"
      />
      <circle cx="20.2" cy="12.8" r="0.9" fill="var(--accent)" />
    </svg>
  );
}

const GROUPS: { label: string; items: [string, string, string][] }[] = [
  {
    label: "网关",
    items: [
      ["overview", "概览", "overview"],
      ["providers", "供应商", "providers"],
      ["groups", "路由组", "groups"],
      ["keys", "网关密钥", "keys"],
    ],
  },
  {
    label: "洞察与隐私",
    items: [
      ["usage", "用量", "usage"],
      ["redact", "隐私与脱敏", "shield"],
    ],
  },
  {
    label: "扩展",
    items: [
      ["plugins", "插件", "plugins"],
      ["mcp", "MCP 工具", "mcp"],
      ["checkin", "每日签到", "checkin"],
    ],
  },
];

export function Sidebar() {
  return (
    <aside
      class="fixed inset-y-0 left-0 z-30 flex w-[212px] flex-col bg-card2/70 backdrop-blur-xl max-md:w-[64px]"
      style={{ borderRight: ".5px solid var(--line-2)" }}
    >
      <div class="flex h-[48px] flex-none items-center gap-2.5 px-4 max-md:justify-center max-md:px-0">
        <PetrelLogo />
        <span class="text-[14px] font-semibold tracking-tight text-fg max-md:hidden">
          petrel
        </span>
        <span
          class="mp-badge max-md:hidden"
          style={{ height: "17px", fontSize: "10px" }}
        >
          Cloud
        </span>
      </div>
      <nav
        class="flex-1 overflow-y-auto px-2.5 pb-3 max-md:px-1.5"
        aria-label="主导航"
      >
        {GROUPS.map((g) => (
          <div key={g.label}>
            <div class="nav-group-label max-md:hidden">{g.label}</div>
            <div class="flex flex-col gap-[1px]">
              {g.items.map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  class="nav-row max-md:justify-center max-md:px-0"
                  data-nav={id}
                  title={label}
                >
                  <Icon name={icon} size={15} />
                  <span class="max-md:hidden">{label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div
        class="flex-none px-2.5 pt-2 pb-2.5 max-md:px-1.5"
        style={{ borderTop: ".5px solid var(--line-2)" }}
      >
        <div
          class="rounded-[8px] bg-pill px-2.5 py-2 max-md:hidden"
          style={{ marginBottom: "6px" }}
        >
          <div class="flex items-center justify-between text-[11.5px] text-muted">
            <span class="flex items-center gap-1.5"><BrandIcon name="Cloudflare" size={12} />网关端点</span>
            <span class="inline-flex items-center gap-1">
              <i class="mp-dot" />
              运行中
            </span>
          </div>
          <div
            class="mono mt-1 truncate text-[11px] text-fg"
            id="side-endpoint"
          >
            加载中…
          </div>
        </div>
        <button
          type="button"
          class="nav-row"
          id="btn-prefs"
          title="连接与偏好设置"
        >
          <Icon name="settings" size={15} />
          <span class="max-md:hidden">连接与设置</span>
        </button>
      </div>
    </aside>
  );
}

export function Topbar() {
  return (
    <header
      class="sticky top-0 z-20 flex h-[48px] items-center justify-between px-5 backdrop-blur-xl"
      style={{
        background: "var(--bar-bg)",
        borderBottom: ".5px solid var(--line-2)",
      }}
    >
      <div class="flex min-w-0 items-center gap-2">
        <button
          type="button"
          id="btn-back"
          class="mp-btn-ghost mp-btn-sm hidden h-7 w-7 p-0 items-center justify-center rounded-[6px]"
          title="返回上一页"
          style={{ display: "inline-flex" }}
        >
          <Icon name="back" size={15} />
        </button>
        <div class="flex min-w-0 items-baseline gap-2.5">
          <h1
            id="page-title"
            class="m-0 truncate text-[14.5px] font-semibold tracking-tight text-fg"
          >
            概览
          </h1>
          <span
            id="page-subtitle"
            class="truncate text-[12px] text-muted"
          ></span>
        </div>
      </div>
      <div class="flex flex-none items-center gap-2">
        <div class="seg" role="group" aria-label="外观主题">
          <button
            type="button"
            data-theme-opt="system"
            class="px-2!"
            title="跟随系统"
          >
            <Icon name="monitor" size={13} />
          </button>
          <button
            type="button"
            data-theme-opt="light"
            class="px-2!"
            title="浅色"
          >
            <Icon name="sun" size={13} />
          </button>
          <button
            type="button"
            data-theme-opt="dark"
            class="px-2!"
            title="深色"
          >
            <Icon name="moon" size={13} />
          </button>
        </div>
        <button
          type="button"
          class="mp-btn mp-btn-sm"
          id="btn-refresh"
          title="刷新当前页"
        >
          <Icon name="refresh" size={13} />
          <span>刷新</span>
        </button>
      </div>
    </header>
  );
}

export function LoadingState({ label = "加载中…" }: { label?: string }) {
  return (
    <div class="flex items-center justify-center gap-2.5 py-20 text-[13px] text-muted">
      <span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-[var(--accent)]" />
      {label}
    </div>
  );
}

export function PrefsModal() {
  return (
    <div id="prefs-mask" class="mp-modal-mask hidden">
      <div
        class="mp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="连接与设置"
      >
        <div
          class="flex items-center justify-between px-5 pt-4 pb-3"
          style={{ borderBottom: ".5px solid var(--line-2)" }}
        >
          <div>
            <h3 class="m-0 text-[14px] font-semibold">连接与偏好设置</h3>
            <p class="m-0 mt-0.5 text-[12px] text-muted">
              管理连接本控制台的管理密钥（ADMIN_TOKEN）与外观主题。
            </p>
          </div>
          <button
            type="button"
            class="mp-btn mp-btn-ghost mp-btn-sm px-1.5"
            id="btn-close-prefs"
          >
            <Icon name="x" size={15} />
          </button>
        </div>
        <div class="flex flex-col gap-4 px-5 py-4">
          <div>
            <label class="mb-1.5 block text-[12px] font-medium text-fg">
              管理令牌 ADMIN_TOKEN
            </label>
            <input
              id="input-admin-token"
              type="password"
              class="mp-input mono w-full"
              placeholder="本地开发默认 petrel-admin"
            />
            <p class="mt-1.5 mb-0 text-[11.5px] text-muted">
              令牌仅保存在当前浏览器 localStorage 中，所有管理请求携带{" "}
              <code>Authorization: Bearer …</code>。
            </p>
          </div>
          <div
            class="rounded-[9px] bg-pill px-3 py-2.5 text-[12px] text-fg2"
            id="prefs-status-line"
          >
            状态：尚未检测
          </div>
        </div>
        <div
          class="flex items-center justify-end gap-2 px-5 py-3.5"
          style={{ borderTop: ".5px solid var(--line-2)" }}
        >
          <button type="button" class="mp-btn" id="btn-cancel-prefs">
            取消
          </button>
          <button
            type="button"
            class="mp-btn mp-btn-primary"
            id="btn-save-prefs"
          >
            测试连接并保存
          </button>
        </div>
      </div>
    </div>
  );
}
