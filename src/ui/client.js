/* petrel dashboard browser client — plain JS, loaded via ?raw and rendered with Hono JSX shell */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const V = () => $("#view");

  let token = localStorage.getItem("petrel_admin_token") || "petrel-admin";
  let current = "overview";
  const navHistory = [];
  const state = {
    usagePeriod: "today",
    provQuery: "",
    mcpQuery: "",
    presets: [],
    openKeyProviders: new Set(),
    toolMap: new Map(),
    editingProviderId: null,
    addingProvider: false,
    presetQuery: '',
    maskAccounts: false,
    usageView: 'overview',
    usageGroupBy: 'provider',
  };

  const META = {
    overview: ["概览", "网关整体运行状态与快速接入"],
    providers: ["供应商", "上游 API 供应商、模型列表与多密钥账号池"],
    groups: ["路由组", "跨供应商故障切换与模型分组路由策略"],
    keys: ["网关密钥", "客户端连接 /v1 使用的密钥、限额与脱敏约束"],
    usage: ["用量", "Token 消耗、估算成本与最近请求明细"],
    redact: ["隐私与脱敏", "发往上游前可逆替换密钥与个人信息，回复自动还原"],
    plugins: ["插件", "随构建打包的 OpenCode 兼容插件、登录与额度"],
    mcp: ["MCP 工具", "通过 HTTP / SSE 协议把插件工具暴露给任意 Agent"],
    checkin: ["每日签到", "插件套餐每日领取额度、北京时间去重与失败重试"],
  };

  function esc(s) {
    return String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }

  // Short-lived client-side GET cache + in-flight de-duplication: switching views reuses fresh
  // responses instead of re-fetching; every mutation clears the cache (and the server cache).
  const apiCache = new Map();
  const apiInflight = new Map();
  let apiEpoch = 0;
  let modelCatalogCache = null;
  let forceFreshUntil = 0;
  function apiCacheTtl(path) {
    const p = String(path || "").split("?")[0];
    if (p === "/providers/presets") return 300000;
    if (p === "/group-meta") return 120000;
    if (p === "/redact") return 30000;
    if (p === "/oauth/presets") return 30000;
    if (p === "/allowances" || p === "/plugins/quotas") return 20000;
    if (p === "/checkin") return 15000;
    if (p === "/plugins" || p === "/mcp-tools") return 10000;
    if (p === "/usage" || p.startsWith("/usage/")) return 5000;
    if (p === "/overview" || p === "/providers" || p === "/groups" || p === "/gateway-keys" || p.startsWith("/providers/") || p.startsWith("/routing/preview")) return 5000;
    return 0;
  }
  function clearApiCache() {
    apiCache.clear();
    apiInflight.clear();
    apiEpoch++;
    modelCatalogCache = null;
  }
  // Force the next reads (≈1.5s window) to bypass both the client cache and the server cache.
  function requestFreshView() {
    clearApiCache();
    forceFreshUntil = Date.now() + 1500;
  }

  async function api(path, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    const headers = {
      "content-type": "application/json",
      authorization: "Bearer " + token,
      ...(opts.headers || {}),
    };
    if (method !== "GET") {
      clearApiCache();
      try {
        const res = await fetch("/api" + path, { ...opts, headers });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data?.error?.message || "HTTP " + res.status;
          if (res.status === 401)
            setTimeout(() => openPrefs("管理令牌无效或缺失，请输入正确的 ADMIN_TOKEN。"), 50);
          throw new Error(msg);
        }
        return data;
      } finally {
        clearApiCache();
      }
    }
    const cc = String(headers["cache-control"] || "").toLowerCase();
    const fresh = opts.fresh === true || opts.noCache === true || cc.includes("no-cache") || cc.includes("no-store") || Date.now() < forceFreshUntil;
    if (fresh) headers["cache-control"] = "no-cache";
    const ttl = apiCacheTtl(path);
    if (!fresh && ttl > 0) {
      const hit = apiCache.get(path);
      if (hit && Date.now() - hit.at < ttl) return hit.data;
    }
    if (apiInflight.has(path)) return apiInflight.get(path);
    const epoch = apiEpoch;
    const p = (async () => {
      const res = await fetch("/api" + path, { ...opts, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || "HTTP " + res.status;
        if (res.status === 401)
          setTimeout(
            () => openPrefs("管理令牌无效或缺失，请输入正确的 ADMIN_TOKEN。"),
            50,
          );
        throw new Error(msg);
      }
      if (ttl > 0 && epoch === apiEpoch) apiCache.set(path, { at: Date.now(), data });
      return data;
    })();
    apiInflight.set(path, p);
    try {
      return await p;
    } finally {
      if (apiInflight.get(path) === p) apiInflight.delete(path);
    }
  }

  function toast(message, kind = "ok") {
    const root = $("#toast-root");
    const el = document.createElement("div");
    el.className = "mp-toast";
    const color =
      kind === "error"
        ? "var(--red)"
        : kind === "info"
          ? "var(--accent)"
          : "var(--green)";
    el.innerHTML = `<span class="mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full" style="background:${kind === "error" ? "var(--red-soft)" : kind === "info" ? "var(--accent-soft)" : "var(--green-soft)"};color:${color};font-size:10px;font-weight:700">${kind === "error" ? "✕" : kind === "info" ? "i" : "✓"}</span><div class="min-w-0 flex-1 break-words">${esc(message)}</div>`;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity .2s";
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  function closeModal() {
    $("#modal-root").innerHTML = "";
    document.removeEventListener("keydown", escModalHandler);
  }
  function escModalHandler(e) {
    if (e.key === "Escape") closeModal();
  }

  function openModal(opts) {
    closeModal();
    const wide = opts.wide ? "max-width:700px" : "";
    const okBtn = opts.hideOk
      ? ""
      : `<button type="button" class="mp-btn mp-btn-primary" id="mp-modal-ok">${esc(opts.okText || "保存")}</button>`;
    $("#modal-root").innerHTML = `
      <div class="mp-modal-mask" id="mp-modal-mask">
        <div class="mp-modal" style="${wide}" role="dialog" aria-modal="true">
          <div class="flex items-start justify-between px-5 pt-4 pb-3" style="border-bottom:.5px solid var(--line-2)">
            <div class="min-w-0 pr-4">
              <h3 class="m-0 text-[14px] font-semibold text-fg">${esc(opts.title || "")}</h3>
              ${opts.desc ? `<p class="m-0 mt-1 text-[12px] text-muted">${esc(opts.desc)}</p>` : ""}
            </div>
            <button type="button" class="mp-btn mp-btn-ghost mp-btn-sm px-1.5" id="mp-modal-x" aria-label="关闭">✕</button>
          </div>
          <div class="overflow-y-auto px-5 py-4" id="mp-modal-body">${opts.body || ""}</div>
          <div class="flex items-center justify-end gap-2 px-5 py-3" style="border-top:.5px solid var(--line-2)">
            <button type="button" class="mp-btn" id="mp-modal-cancel">${opts.cancelText ? esc(opts.cancelText) : opts.hideOk ? "关闭" : "取消"}</button>
            ${okBtn}
          </div>
        </div>
      </div>`;
    document.addEventListener("keydown", escModalHandler);
    $("#mp-modal-x").onclick = closeModal;
    $("#mp-modal-cancel").onclick = closeModal;
    $("#mp-modal-mask").onclick = (e) => {
      if (e.target.id === "mp-modal-mask") closeModal();
    };
    const ok = $("#mp-modal-ok");
    if (ok) {
      ok.onclick = async () => {
        const errBox = $("#mp-modal-err");
        if (errBox) errBox.remove();
        const prev = ok.textContent;
        ok.disabled = true;
        ok.textContent = "处理中…";
        try {
          const myMask = document.getElementById('mp-modal-mask');
          const keep = await opts.onOk?.($("#mp-modal-body"), closeModal);
          if (keep !== false && !opts.stayOpen && document.getElementById('mp-modal-mask') === myMask) closeModal();
        } catch (e) {
          const body = $("#mp-modal-body");
          if (body)
            body.insertAdjacentHTML(
              "afterbegin",
              `<div class="mb-3 rounded-[8px] px-3 py-2 text-[12px]" style="background:var(--red-soft);color:var(--red)" id="mp-modal-err">${esc(e.message)}</div>`,
            );
          else toast(e.message, "error");
        } finally {
          ok.disabled = false;
          ok.textContent = prev;
        }
      };
    }
    if (opts.onMount) opts.onMount($("#mp-modal-body"));
  }

  function confirmBox(title, message, onOk) {
    openModal({
      title,
      body: `<p class="m-0 text-[13px] text-fg2">${esc(message)}</p>`,
      okText: "确认",
      onOk,
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast("已复制到剪贴板");
  }

  function switchHtml(on, attrs) {
    return `<button type="button" class="mp-switch" role="switch" aria-checked="${on ? "true" : "false"}" ${attrs || ""}></button>`;
  }

  function setNavChrome(view, push = true) {
    current = view;
    const [title, sub] = META[view] || META.overview;
    $("#page-title").textContent = title;
    $("#page-subtitle").textContent = sub;
    $$(".nav-row[data-nav]").forEach((b) =>
      b.classList.toggle("on", b.dataset.nav === view),
    );
    $("#btn-back").style.display =
      navHistory.length > 0 ? "inline-flex" : "none";
    if (push) {
      navHistory.push(view);
      history.replaceState(null, "", "#/" + view);
    }
  }

  function go(view) {
    if (!META[view]) return;
    state.editingProviderId = null;
    state.addingProvider = false;
    state.presetQuery = '';
    closeModal();
    closeEditorModal();
    setNavChrome(view, true);
    loadView(view);
  }

  async function loadView(view = current) {
    const v = V();
    v.innerHTML =
      '<div class="mp-card flex items-center justify-center gap-3 py-20 text-muted"><span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line border-t-[var(--accent)]"></span>加载中…</div>';
    try {
      if (view === "overview") await renderOverview();
      else if (view === "providers") await renderProviders();
      else if (view === "groups") await renderGroups();
      else if (view === "keys") await renderKeys();
      else if (view === "usage") await renderUsage();
      else if (view === "redact") await renderRedact();
      else if (view === "plugins") await renderPlugins();
      else if (view === "mcp") await renderMcp();
      else if (view === "checkin") await renderCheckin();
    } catch (e) {
      v.innerHTML = `<div class="mp-card flex flex-col items-center gap-3 py-14"><p class="m-0 text-[13px]" style="color:var(--red)">加载失败：${esc(e.message)}</p><div class="flex gap-2"><button class="mp-btn" id="err-prefs">检查管理令牌</button><button class="mp-btn" id="err-retry">重试</button></div></div>`;
      $("#err-prefs").onclick = () => openPrefs();
      $("#err-retry").onclick = () => loadView(view);
    }
  }

  // ---------- Overview ----------
  async function renderOverview() {
    const [o, usage] = await Promise.all([
      api("/overview"),
      api("/usage?period=24h"),
    ]);
    const origin = location.origin;
    V().innerHTML = `
      <div class="grid grid-cols-4 gap-3 max-lg:grid-cols-2">
        ${[
          [
            "已配置供应商",
            o.providers,
            o.pluginProviders.length + " 个插件供应商",
          ],
          ["上游密钥 / 账号", o.providerKeys, "账号池支持故障自动切换"],
          ["路由组", o.groups, "跨模型或跨供应商兜底"],
          [
            "网关密钥",
            o.gatewayKeys,
            o.gatewayKeys ? "已启用密钥鉴权" : "当前使用默认口令 petrel",
          ],
        ]
          .map(
            ([t, n, h]) => `
          <div class="mp-card p-4">
            <div class="text-[12px] text-muted">${t}</div>
            <div class="mt-1.5 text-[26px] font-semibold leading-none tracking-tight text-fg">${esc(n)}</div>
            <div class="mt-2 truncate text-[11.5px] text-muted">${esc(h)}</div>
          </div>`,
          )
          .join("")}
      </div>
      <div class="mt-4 grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <div class="mp-card p-5">
          <div class="flex items-center justify-between">
            <h2 class="m-0 text-[13.5px] font-semibold">客户端接入网关</h2>
            <button class="mp-btn mp-btn-sm mp-btn-ghost" data-copy="${esc(origin)}">复制地址</button>
          </div>
          <p class="mt-1.5 mb-3 text-[12px] text-muted">同时支持 OpenAI、Anthropic Messages、Responses 与 Gemini 协议入口，自动互转。</p>
          <pre class="mono m-0 overflow-x-auto rounded-[9px] bg-pill p-3.5 text-[11.5px] leading-relaxed text-fg2">export OPENAI_BASE_URL="${esc(origin)}/v1"
export OPENAI_API_KEY="petrel"
export ANTHROPIC_BASE_URL="${esc(origin)}"
export ANTHROPIC_API_KEY="petrel"</pre>
          <p class="mt-2.5 mb-0 text-[11.5px] text-muted">未签发网关密钥前默认口令为 <code>petrel</code>；签发后仅签发的密钥或管理令牌可用。</p>
        </div>
        <div class="mp-card p-5">
          <div class="flex items-center justify-between">
            <h2 class="m-0 text-[13.5px] font-semibold">近 24 小时用量</h2>
            <button class="mp-btn mp-btn-sm mp-btn-ghost" data-nav="usage">查看详情 →</button>
          </div>
          <div class="mt-3 grid grid-cols-3 gap-3 text-center">
            <div class="rounded-[8px] bg-pill py-2.5"><div class="text-[18px] font-semibold">${esc(usage.summary.calls)}</div><div class="text-[11px] text-muted">调用次数</div></div>
            <div class="rounded-[8px] bg-pill py-2.5"><div class="text-[18px] font-semibold">${esc(Number(usage.summary.errors))}</div><div class="text-[11px] text-muted">错误次数</div></div>
            <div class="rounded-[8px] bg-pill py-2.5"><div class="text-[18px] font-semibold">$${Number(usage.summary.cost || 0).toFixed(3)}</div><div class="text-[11px] text-muted">估算成本</div></div>
          </div>
          <div class="mt-3 text-[12px] text-muted">输入 Token ${Number(usage.summary.input_tokens || 0).toLocaleString()} · 输出 Token ${Number(usage.summary.output_tokens || 0).toLocaleString()}</div>
        </div>
      </div>
      <div class="mp-card mt-4 p-5">
        <h2 class="m-0 text-[13.5px] font-semibold">快速添加预设供应商</h2>
        <p class="mt-1 mb-3 text-[12px] text-muted">选择预设并粘贴 API Key 即可接入，模型列表与接口协议自动填充。</p>
        <div class="flex flex-wrap items-center gap-2.5">
          <span id="ov-preset-icon" class="flex items-center"></span>
          <select id="ov-preset" class="mp-select w-[260px]"></select>
          <select id="ov-region" class="mp-select hidden w-[170px]"></select>
          <input id="ov-key" class="mp-input mono flex-1 min-w-[220px]" type="password" placeholder="粘贴供应商 API Key" />
          <button class="mp-btn mp-btn-primary" id="ov-add-preset">添加供应商</button>
        </div>
      </div>`;
    state.presets = await api("/providers/presets");
    $("#ov-preset").innerHTML = presetGroupedOptionsHtml(state.presets);
    const syncOvRegion = () => {
      const pr = state.presets.find((x) => x.id === $("#ov-preset").value);
      const rSel = $("#ov-region");
      if (!rSel) return;
      const regs = pr?.regions || [];
      rSel.classList.toggle("hidden", regs.length === 0);
      rSel.innerHTML = `<option value="">默认套餐 / 区域</option>` + regs.map((r) => `<option value="${esc(r.id)}">${esc(regionLabelZh(r.name))}</option>`).join("");
      if (window.brandTileHtml && $("#ov-preset-icon")) $("#ov-preset-icon").innerHTML = window.brandTileHtml((pr?.id || "") + " " + (pr?.name || ""), 32) || "";
    };
    $("#ov-preset").addEventListener("change", syncOvRegion);
    syncOvRegion();
    $("#ov-add-preset").onclick = async () => {
      try {
        const r = await api("/providers", {
          method: "POST",
          body: JSON.stringify({
            preset: $("#ov-preset").value,
            regionId: $("#ov-region")?.value || undefined,
            apiKey: $("#ov-key").value.trim(),
          }),
        });
        if (r.fetchedCount) toast(`供应商已添加，并自动拉取 ${r.fetchedCount} 个模型`);
        else if (r.fetchError) toast("供应商已添加（自动拉取模型失败，可稍后点获取模型重试）", "info");
        else toast("供应商已添加");
        go("providers");
      } catch (e) {
        toast(e.message, "error");
      }
    };
  }

  // ---------- Providers ----------
  function providerTile(name, iconUrl) {
    if (iconUrl && (String(iconUrl).startsWith('https://') || String(iconUrl).startsWith('data:image/'))) {
      return `<span class="brand-tile" style="width:32px;height:32px;padding:5px"><img src="${esc(iconUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:contain;border-radius:5px"/></span>`;
    }
    if (window.brandTileHtml) {
      const branded = window.brandTileHtml(name, 32);
      if (branded) return branded;
    }
    const colors = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const c = colors[h % colors.length];
    const initials = name.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '').slice(0, 2).toUpperCase() || "P";
    return `<span class="flex h-8 w-8 flex-none items-center justify-center rounded-[9px] text-[11.5px] font-semibold text-white" style="background:${c}">${esc(initials)}</span>`;
  }


  // ---------- Providers list, in-place Add sheet & modal editor (aligned with magpie app.js) ----------


  function regionLabelZh(name) {
    const map = {
      "Pay as you go": "按量付费 (Pay as you go)",
      "Coding Plan": "Coding Plan 编程套餐",
      "Agent Plan": "Agent Plan 套餐",
      "Token Plan": "Token Plan 套餐",
      China: "中国大陆",
      Global: "全球国际",
    };
    return map[name] || name;
  }

  function presetGroupedOptionsHtml(presets, selectedId) {
    const groups = [
      ["vendor", "模型厂商（官方直连）"],
      ["relay", "聚合 / 中转平台"],
      ["local", "本地模型服务（Workers 需隧道地址可达）"],
      ["remote", "远程网关"],
    ];
    return groups.map(([cat, label]) => {
      const list = presets.filter((p) => (p.category || "vendor") === cat);
      if (!list.length) return "";
      return `<optgroup label="${label}">${list.map((p) => `<option value="${esc(p.id)}" ${selectedId === p.id ? "selected" : ""}>${esc(p.name)}${p.models.length ? "（" + p.models.length + " 预置模型）" : "（在线拉取模型）"}</option>`).join("")}</optgroup>`;
    }).join("");
  }

  async function renderProviders() {
    const [list, presets] = await Promise.all([
      api("/providers"),
      state.presets.length ? Promise.resolve(state.presets) : api("/providers/presets"),
    ]);
    state.presets = presets;
    if (!list.length) state.addingProvider = true;
    if (state.addingProvider) return drawAddSheet(list, presets);

    const q = (state.provQuery || '').toLowerCase();
    const filtered = list.filter((p) => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.models.some((m) => m.id.toLowerCase().includes(q)));
    V().innerHTML = `
      <div class="mb-3.5 flex items-center gap-2.5">
        <input id="prov-search" class="mp-input h-[30px] flex-1 max-w-[360px]" type="search" placeholder="搜索已添加的供应商…" value="${esc(state.provQuery)}" />
        <span class="flex-1"></span>
        <button class="mp-btn mp-btn-sm mp-btn-ghost" type="button" data-oauth-open="">订阅授权登录</button>
        <button class="mp-btn mp-btn-sm mp-btn-ghost" id="btn-batch-fetch-models">拉取全部模型</button>
        <button class="mp-btn mp-btn-sm mp-btn-primary" data-act="open-add-sheet" style="height:28px">+ 添加供应商</button>
      </div>
      <div id="prov-list" class="mp-card overflow-hidden">
        ${filtered.length ? filtered.map((p) => {
          const selectedCount = p.models.filter((m) => !m.disabled).length;
          return `<div class="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-pill" data-row-prov="${esc(p.id)}" data-card-id="${esc(p.id)}" style="border-bottom:.5px solid var(--line-2)">
            ${providerTile(p.name, p.icon || p.options?.icon)}
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="truncate text-[13px] font-medium text-fg">${esc(p.name)}</span>
                ${p.options?.presetId ? `<span class="text-[11px] text-muted">${esc(p.options.presetId)}</span>` : ''}
                ${p.kind === 'plugin' ? '<span class="mp-badge mp-badge-accent">插件</span>' : ''}
                ${p.oauthKind ? '<span class="mp-badge mp-badge-accent">订阅授权</span>' : ''}
                ${p.enabled ? '' : '<span class="mp-badge">已停用</span>'}
              </div>
              <div class="mt-0.5 truncate text-[11.5px] text-muted">${esc(hostLabel(p.base_url))} · ${selectedCount} / ${p.models.length} 个模型已选</div>
            </div>
            <div class="flex flex-none items-center gap-2">
              ${p.oauthKind ? `<button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" data-act="oauth-login" data-oauth-open="${esc(p.oauthKind)}" data-provider="${esc(p.id)}" title="为该订阅授权登录新账号">+ 授权账号</button>` : ''}
              <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" data-act="fetch-prov-models" data-id="${esc(p.id)}" title="从上游拉取模型">获取模型</button>
              <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" data-act="test-prov" data-id="${esc(p.id)}">测试</button>
              ${switchHtml(p.enabled, `data-act="toggle-prov" data-id="${esc(p.id)}"`)}
            </div>
            <span class="text-muted">›</span>
          </div>`
        }).join('') : `<div class="py-12 text-center text-[12.5px] text-muted">没有匹配的已添加供应商。点击右上角「+ 添加供应商」打开预设面板。</div>`}
      </div>`;

    $('#prov-search').oninput = (e) => { state.provQuery = e.target.value; renderProvidersKeepFocus(); };
    $('#btn-batch-fetch-models').onclick = async (e) => {
      const btn = e.currentTarget;
      const targets = list.filter((x) => x.kind !== 'plugin' && x.enabled);
      if (!targets.length) return toast('没有可拉取的非插件供应商', 'info');
      btn.disabled = true; btn.textContent = '拉取中…';
      let ok = 0, fail = 0, total = 0;
      for (const t of targets) {
        try { const r = await api('/providers/' + encodeURIComponent(t.id) + '/fetch-models', { method: 'POST', body: '{}' }); ok++; total += r.fetchedCount || 0; } catch { fail++; }
      }
      toast(`拉取完成：${ok} 个供应商成功（共 ${total} 个模型）${fail ? '，' + fail + ' 个失败' : ''}`);
      renderProviders();
    };
  }

  function hostLabel(url) {
    try { return new URL(url).host } catch { return url || '自定义端点' }
  }

  function renderProvidersKeepFocus() {
    const pos = $('#prov-search')?.selectionStart || 0;
    renderProviders().then(() => {
      const s = $('#prov-search');
      if (s) { s.focus(); s.setSelectionRange(pos, pos); }
    });
  }

  // ---------- In-place Add sheet (mirrors #addSheet / pv-adding in magpie) ----------
  function drawAddSheet(list, presets) {
    const hasAdded = list.length > 0;
    V().innerHTML = `
      <div class="mp-sheet-in" id="add-sheet-view">
        <div class="flex flex-wrap items-center justify-between gap-3" style="padding:0 2px">
          <div>
            ${hasAdded
              ? `<button type="button" class="mp-btn mp-btn-sm" id="add-sheet-back" title="返回已添加的供应商">‹ 返回已添加 <span class="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[11px] text-muted" style="background:var(--pill)">${list.length}</span></button>`
              : '<span class="px-1 text-[13px] font-medium text-fg">添加你的第一个供应商</span>'}
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input id="add-sheet-q" class="mp-input h-[28px] w-[280px] text-[12px]" type="search" spellcheck="false" autocomplete="off" placeholder="查找厂商，或粘贴 URL 和 Key…" value="${esc(state.presetQuery)}" />
            <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost text-[12px]" id="add-sheet-custom" title="任意 OpenAI 或 Anthropic 兼容 URL">+ 自定义供应商</button>
            <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost text-[12px]" id="add-sheet-import" title="从 JSON 配置导入供应商">导入…</button>
          </div>
        </div>
        <div id="add-tiles-root"></div>
      </div>`;

    const isAdded = (pr) => list.some((prov) => prov.id === pr.id || prov.options?.presetId === pr.id);
    const byId = new Map(presets.map((p) => [p.id, p]));

    function drawTiles() {
      const root = $('#add-tiles-root');
      const q = (state.presetQuery || '').trim().toLowerCase();
      const hitOne = (pr) => !q || pr.name.toLowerCase().includes(q) || pr.id.toLowerCase().includes(q) || hostLabel(pr.baseUrl).toLowerCase().includes(q) || (pr.note || '').toLowerCase().includes(q) || (pr.fullName || '').toLowerCase().includes(q);

      const SECTIONS = [
        ['vendor', '厂商', '模型官方 API'],
        ['relay', '中转', '一个密钥，多家模型'],
        ['local', '本机服务', '本地运行，通常免密钥'],
        ['remote', '远程网关', '局域网内共享的另一台网关'],
      ];
      const pairedChild = new Set();
      let html = '', any = false;

      const genericIc = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"/></svg>';

      for (const [kind, title, hint] of SECTIONS) {
        const items = presets.filter((p) => (p.category || 'vendor') === kind);
        const pairs = [];
        for (const p of items) {
          if (pairedChild.has(p.id)) continue;
          const cn = byId.get(p.id + '-cn');
          if (cn && (cn.category || 'vendor') === kind) {
            pairedChild.add(cn.id);
            pairs.push({ g: p, cn });
          } else {
            pairs.push({ g: p, cn: null });
          }
        }
        const shown = pairs.filter(({ g, cn }) => hitOne(g) || (cn && hitOne(cn)));
        if (!shown.length) continue;
        any = true;
        html += `<div class="flex items-baseline gap-2 px-2 pt-5 pb-1.5 text-[12px]"><b class="text-[13px] font-semibold text-fg">${title}</b><span class="text-muted">${hint}</span></div>`;
        html += '<div class="grid gap-x-3 gap-y-[1px]" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">';
        for (const { g, cn } of shown) {
          const both = cn ? [g, cn] : [g];
          const hasOne = both.some((x) => isAdded(x));
          const label = cn ? g.name.replace(/\s*\(China\)$/i, '').replace(/\s*\(中国\)$/, '') : (g.name || g.id);
          const tipLines = cn
            ? [`Global ${g.baseUrl}${isAdded(g) ? ' · 已添加' : ''}`, `China ${cn.baseUrl}${isAdded(cn) ? ' · 已添加' : ''}`]
            : [g.note || hostLabel(g.baseUrl), isAdded(g) ? `${g.name} 已添加 — 点击打开编辑` : (g.baseUrl || '')];
          const ic = window.brandIconHtml ? (window.brandIconHtml(g.id + ' ' + g.name, 18) || genericIc) : genericIc;
          html += `<button type="button" class="mp-tile" data-pair-g="${esc(g.id)}" data-pair-cn="${cn ? esc(cn.id) : ''}" title="${esc(tipLines.join('\n'))}">
            <span class="mp-tile-ic">${ic}</span>
            <span class="min-w-0 flex-1 truncate text-[13px]">${esc(label)}</span>
            ${hasOne ? '<span class="mp-have-dot" title="已添加"></span>' : ''}
          </button>`;
        }
        html += '</div>';
      }

      const subHtml = window.petrelOAuth ? window.petrelOAuth.sectionHtml(q) : '';
      if (subHtml) { html = subHtml + (any ? html : ''); any = true; }

      if (!any) {
        html = `<div class="px-2 py-8 text-[12.5px] text-muted">没有找到 “${esc(state.presetQuery.trim())}”。 <button type="button" class="pe-link" id="none-add-custom">作为自定义供应商添加</button> 或 <button type="button" class="pe-link" id="none-find-plugins">在插件中查找</button></div>`;
      } else {
        html += `<div class="mt-6 px-2 text-[12px] text-muted">更多订阅套餐供应商可通过插件提供：<button type="button" class="pe-link" id="sheet-go-plugins">打开「插件」页 →</button></div>`;
      }
      root.innerHTML = html;

      root.querySelectorAll('[data-pair-g]').forEach((btn) => {
        btn.onclick = () => {
          const g = byId.get(btn.dataset.pairG);
          const cn = btn.dataset.pairCn ? byId.get(btn.dataset.pairCn) : null;
          const both = cn ? [g, cn] : [g];
          const next = both.find((x) => !isAdded(x));
          if (!next) {
            const target = both[0];
            const existing = list.find((prov) => prov.id === target.id || prov.options?.presetId === target.id) || list.find((prov) => prov.options?.presetId === g.id);
            if (existing) openEditorModal(existing.id, { fromAddSheet: true });
            return;
          }
          openPresetDraftModal(next);
        };
      });
      $('#none-add-custom')?.addEventListener('click', () => openCustomDraftModal({}));
      $('#none-find-plugins')?.addEventListener('click', () => { state.addingProvider = false; go('plugins'); });
      $('#sheet-go-plugins')?.addEventListener('click', () => { state.addingProvider = false; go('plugins'); });
    }

    drawTiles();
    const back = $('#add-sheet-back');
    if (back) back.onclick = closeAddSheet;
    $('#add-sheet-custom').onclick = () => openCustomDraftModal({});
    $('#add-sheet-import').onclick = () => openImportModal();

    const qInput = $('#add-sheet-q');
    qInput.oninput = () => { state.presetQuery = qInput.value; drawTiles(); };
    qInput.onkeydown = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (qInput.value) { qInput.value = ''; state.presetQuery = ''; drawTiles(); }
      else closeAddSheet();
    };
    qInput.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text') || '';
      const parsed = parsePastedSetup(text);
      if (parsed) {
        e.preventDefault();
        qInput.value = ''; state.presetQuery = '';
        toast('已识别粘贴的 URL / Key 配置，请在编辑器中确认并保存');
        openCustomDraftModal(parsed);
      }
    });
    setTimeout(() => { if (state.addingProvider) qInput.focus({ preventScroll: true }); }, 0);
  }

  function closeAddSheet() {
    state.addingProvider = false;
    state.presetQuery = '';
    renderProviders();
  }

  // Parse pasted curl commands, env exports, or "URL key" into a custom draft
  function parsePastedSetup(text) {
    const raw = String(text || '').trim();
    if (!raw) return null;
    if (/\bcurl(\.exe)?\b/.test(raw)) {
      const s = raw.replace(/(?:\\|\^|`)[ \t]*\r?\n/g, ' ');
      const tokens = [];
      const re = /'([^']*)'|"([^"]*)"|(\S+)/g;
      let m;
      while ((m = re.exec(s))) tokens.push(m[1] ?? m[2] ?? m[3] ?? '');
      let url = '', body = '';
      const headers = [];
      for (let i = 0; i < tokens.length; i++) {
        const x = tokens[i];
        if (x === '-H' || x === '--header') headers.push(tokens[++i] || '');
        else if (x === '--url') url = tokens[++i] || '';
        else if (/^(-d|--data(-raw|-binary|-ascii)?|--json)$/.test(x)) body = tokens[++i] || '';
        else if (x.startsWith('-')) { if (['-X', '--request', '-u', '--user', '-o', '--output'].includes(x)) i++; }
        else if (/^https?:\/\//i.test(x) && !url) url = x;
      }
      let kind = 'chat', base = url.replace(/\/+$/, '');
      if (/\/chat\/completions$/i.test(base)) base = base.replace(/\/chat\/completions$/i, '');
      else if (/\/messages$/i.test(base)) { kind = 'anthropic'; base = base.replace(/\/messages$/i, ''); }
      else if (/\/responses$/i.test(base)) { kind = 'responses'; base = base.replace(/\/responses$/i, ''); }
      else if (/anthropic/i.test(base)) kind = 'anthropic';
      if (kind === 'anthropic' && !/\/v1$/i.test(base)) base += '/v1';
      let apiKey = '', model = '';
      for (const h of headers) {
        const hm = /^\s*(authorization|x-api-key|api-key)\s*:\s*(.*?)\s*$/i.exec(h);
        if (!hm) continue;
        const v = hm[1].toLowerCase() === 'authorization' ? hm[2].replace(/^bearer\s+/i, '') : hm[2];
        if (!v || /^\$|^<.*>$|^[%].*%$|your[-_]|api[-_]?key$|x{5,}|\.\.\.|^\{\{/i.test(v)) continue;
        apiKey = v; break;
      }
      try { model = JSON.parse(body.replace(/\\"/g, '"')).model || '' } catch {}
      if (url) return { kind, baseUrl: base, apiKey, model };
    }

    // Environment variables (export / .env / JSON env object)
    const vars = {};
    const put = (k, v) => { if (!(k in vars) && v && String(v).trim()) vars[k] = String(v).trim().replace(/^["']|["']$/g, '') };
    const pairRe = /(?:export\s+|setx?\s+|\$env:)?\b([A-Z][A-Z0-9_]{2,})\b\s*[=:]\s*["']?([^\s"',}\r\n]+)/g;
    let em;
    while ((em = pairRe.exec(raw))) put(em[1], em[2]);
    if (vars.ANTHROPIC_BASE_URL || vars.ANTHROPIC_API_KEY || vars.ANTHROPIC_AUTH_TOKEN || vars.OPENAI_BASE_URL || vars.OPENAI_API_KEY) {
      const isAnth = Boolean(vars.ANTHROPIC_BASE_URL || vars.ANTHROPIC_API_KEY || vars.ANTHROPIC_AUTH_TOKEN);
      let base = isAnth ? (vars.ANTHROPIC_BASE_URL || '') : (vars.OPENAI_BASE_URL || '');
      base = base.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/messages$/i, '');
      if (isAnth && base && !/\/v1$/i.test(base)) base += '/v1';
      const apiKey = isAnth ? (vars.ANTHROPIC_API_KEY || vars.ANTHROPIC_AUTH_TOKEN || '') : (vars.OPENAI_API_KEY || '');
      if (base || apiKey) {
        return { kind: isAnth ? 'anthropic' : 'chat', baseUrl: base || (isAnth ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'), apiKey, model: vars.ANTHROPIC_MODEL || vars.OPENAI_MODEL || '', name: (() => { try { return new URL(base).hostname } catch { return '导入的供应商' } })() };
      }
    }

    // Bare "https://... [key]"
    const two = /^(https?:\/\/\S+)(?:\s+(\S+))?$/.exec(raw);
    if (two) return { kind: 'chat', baseUrl: two[1].replace(/\/(chat\/completions)$/i, '').replace(/\/+$/, ''), apiKey: two[2] && !/\s/.test(two[2]) ? two[2] : '' };
    return null;
  }

  window.petrelParsePastedSetup = parsePastedSetup;

  // ---------- Modal editor over list / add sheet ----------
  let editorEscHandler = null;
  function closeEditorModal() {
    const r = document.getElementById('editor-modal-root');
    if (r) r.innerHTML = '';
    if (editorEscHandler) { document.removeEventListener('keydown', editorEscHandler, true); editorEscHandler = null; }
  }

  function mountEditorModal({ providerId = null, preset = null, draft = {} }) {
    closeEditorModal();
    const root = document.getElementById('editor-modal-root');
    root.innerHTML = `<div class="mp-modal-mask" id="pe-modal-mask" style="z-index:40;background:rgba(0,0,0,.22)"><div class="mp-modal overflow-y-auto" style="max-width:860px;width:96vw;max-height:90vh"><div id="pe-modal-mount" class="px-5 pt-3 pb-4"></div></div></div>`;
    const mount = document.getElementById('pe-modal-mount');
    editorEscHandler = (e) => {
      if (e.key !== 'Escape') return;
      if (document.getElementById('mp-modal-mask')) return; // a nested modal is open; let it handle Esc
      e.preventDefault(); e.stopPropagation();
      closeEditorModal();
    };
    document.addEventListener('keydown', editorEscHandler, true);
    document.getElementById('pe-modal-mask').onclick = (e) => {
      if (e.target.id === 'pe-modal-mask' && !document.getElementById('mp-modal-mask')) closeEditorModal();
    };

    const refreshBehind = () => { if (current === 'providers') renderProviders().catch(() => {}); };
    const edFactory = window.createProviderEditor({
      api, toast, esc, openModal, confirmBox, copyText, providerTile,
      onBack: () => closeEditorModal(),
      onSaved: (row) => {
        closeEditorModal();
        if (current === 'providers') {
          renderProviders().then(() => {
            const el = document.querySelector(`[data-card-id="${CSS.escape(row.id)}"]`);
            if (el) el.classList.add('pv-added-flash');
          }).catch(() => {});
        }
      },
      onSavedBackground: () => refreshBehind(),
      openEditor: (id) => mountEditorModal({ providerId: id }),
      openAddModal: (pid) => {
        const pr = state.presets.find((x) => x.id === pid);
        mountEditorModal({ preset: pr || null, draft: { id: pid + '-2', name: undefined } });
      },
    });
    const container = document.getElementById('pe-modal-mount');
    edFactory.render(providerId, { mode: 'modal', container, preset, draft }).catch((e) => {
      toast('打开编辑器失败：' + e.message, 'error');
    });
  }

  function openEditorModal(providerId, opts = {}) {
    void opts;
    mountEditorModal({ providerId });
  }

  function openPresetDraftModal(preset) {
    mountEditorModal({ preset, draft: {} });
  }

  function openCustomDraftModal(parsed) {
    const idGuess = parsed.baseUrl ? (() => { try { return new URL(parsed.baseUrl).hostname.split('.').filter((s) => s !== 'api' && s !== 'www')[0] } catch { return '' } })() : '';
    mountEditorModal({ preset: null, draft: { id: idGuess, name: parsed.name || idGuess, kind: parsed.kind || 'chat', baseUrl: parsed.baseUrl || '', apiKey: parsed.apiKey || '', model: parsed.model || '' } });
  }

  function openImportModal() {
    openModal({
      title: '导入供应商配置', okText: '导入', wide: true,
      body: `
        <p class="mt-0 mb-2 text-[12px] text-muted">粘贴供应商 JSON 数组（支持字段 <code>id</code> / <code>name</code>、<code>baseUrl</code> 或 <code>base_url</code>、<code>kind</code>、<code>models</code>、<code>apiKey</code>）。</p>
        <textarea id="imp-json" rows="8" class="mp-textarea mono w-full" placeholder='[{"name":"My Relay","baseUrl":"https://api.example.com/v1","apiKey":"sk-..."}]'></textarea>
        <div class="mt-2 text-[12px]"><button type="button" class="pe-link" id="imp-export-link">或导出当前已添加的供应商 JSON</button></div>`,
      onMount() {
        document.getElementById('imp-export-link').onclick = async () => {
          const list = await api('/providers');
          openModal({
            title: '导出当前供应商配置', hideOk: true,
            body: `<textarea class="mp-textarea mono w-full" rows="10" readonly>${esc(JSON.stringify(list.map((p) => ({ id: p.id, name: p.name, kind: p.kind, baseUrl: p.base_url, npm: p.npm, models: p.models, headers: p.headers, options: p.options })), null, 2))}</textarea>`,
          });
        };
      },
      async onOk() {
        let arr;
        try { arr = JSON.parse(document.getElementById('imp-json').value) } catch { throw new Error('JSON 格式不正确') }
        if (!Array.isArray(arr)) throw new Error('需要 JSON 数组');
        let ok = 0;
        for (const item of arr) {
          if (!item || !(item.baseUrl || item.base_url)) continue;
          const models = Array.isArray(item.models) ? item.models.map((m) => typeof m === 'string' ? { id: m, name: m } : m) : [];
          await api('/providers', { method: 'POST', body: JSON.stringify({ id: item.id, name: item.name || item.id, kind: item.kind || 'chat', baseUrl: item.baseUrl || item.base_url, npm: item.npm, models, apiKey: item.apiKey }) });
          ok++;
        }
        toast(`已导入 ${ok} 个供应商`);
        state.addingProvider = false;
        loadView('providers');
      },
    });
  }

  async function loadKeyPanel(pid) {
    const box = document.getElementById("kpanel-" + CSS.escape(pid));
    if (!box) return;
    try {
      const keys = await api("/providers/" + encodeURIComponent(pid) + "/keys");
      const now = Date.now();
      box.innerHTML = keys.length
        ? `
        <table class="mp-table">
          <thead><tr><th>标签</th><th>密钥</th><th>优先级 / 权重</th><th>路由状态</th><th>启用</th><th></th></tr></thead>
          <tbody>${keys
            .map(
              (k) => `
            <tr>
              <td class="font-medium text-fg">${esc(k.label)}</td>
              <td class="mono text-muted">${esc(k.secret)}</td>
              <td class="mono text-muted">${k.priority} / ${k.weight}</td>
              <td>${k.cooldown_until > now ? `<span class="mp-badge mp-badge-amber" title="${new Date(k.cooldown_until).toLocaleString()}">冷却中 · 至 ${new Date(k.cooldown_until).toLocaleTimeString()}</span>` : '<span class="mp-badge mp-badge-green">可路由</span>'}</td>
              <td>${switchHtml(k.enabled, `data-act="toggle-key" data-id="${k.id}" data-pid="${esc(pid)}"`)}</td>
              <td class="text-right whitespace-nowrap">
                ${k.cooldown_until > now ? `<button class="mp-btn mp-btn-sm mp-btn-ghost" data-act="uncool-key" data-id="${k.id}" data-pid="${esc(pid)}">清除冷却</button>` : ""}
                <button class="mp-btn mp-btn-sm mp-btn-danger" data-act="del-key" data-id="${k.id}" data-pid="${esc(pid)}">删除</button>
              </td>
            </tr>`,
            )
            .join("")}</tbody>
        </table>`
        : '<p class="m-0 py-1 text-[12px] text-muted">尚未添加 API Key 或登录账号。点击上方「+ 密钥」添加。</p>';
    } catch (e) {
      box.innerHTML = `<p class="m-0 text-[12px]" style="color:var(--red)">${esc(e.message)}</p>`;
    }
  }

  // ---------- Groups ----------
  async function fetchGroupMeta() {
    if (!state.groupMeta) state.groupMeta = await api('/group-meta');
    return state.groupMeta;
  }

  async function fetchModelCatalog() {
    if (modelCatalogCache && Date.now() - modelCatalogCache.at < 10000) return modelCatalogCache.data;
    const r = await fetch('/v1/models', { headers: { authorization: 'Bearer ' + token } });
    const j = await r.json().catch(() => ({ data: [] }));
    const data = (j.data || []).filter((m) => m.object === 'model');
    modelCatalogCache = { at: Date.now(), data };
    return data;
  }

  async function renderGroups() {
    const [groups, meta] = await Promise.all([api('/groups'), fetchGroupMeta()]);
    const stratLabel = (r) => {
      const n = r === 'round-robin' ? 'rotate' : r || '';
      const f = meta.strategies.find((x) => x.value === n);
      if (f) return f.label;
      return meta.pluginStrategies?.includes(r) ? `插件 · ${r}` : r || '额度优先';
    };
    const q = (state.groupQuery || '').toLowerCase();
    const shown = groups.filter((g) => !q || g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q));

    V().innerHTML = `
      <div class="mb-3.5 flex flex-wrap items-center gap-2">
        <input id="group-search" class="mp-input h-[30px] w-[240px]" type="search" placeholder="搜索分组…" value="${esc(state.groupQuery || '')}" />
        <div class="flex flex-1 items-center gap-1.5">
          <input id="grp-try-model" class="mp-input mono h-[30px] w-[220px]" placeholder="试算模型或 group/<id>" />
          <button class="mp-btn mp-btn-sm" id="grp-try-btn">路由试算</button>
        </div>
        <button class="mp-btn mp-btn-sm mp-btn-primary" id="btn-new-group" style="height:28px">+ 新建分组</button>
      </div>
      ${shown.length ? `<div class="flex flex-col gap-3">${shown.map((g) => {
        const listedRef = 'group/' + (g.options?.listedAs || g.id);
        const offSet = new Set(g.options?.off || []);
        const wMap = g.options?.weights || {};
        return `<div class="mp-card overflow-hidden" data-card-id="${esc(g.id)}">
          <div class="p-4">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-[14px] font-semibold text-fg">${esc(g.name)}</span>
                  <span class="mp-badge mp-badge-accent">${esc(stratLabel(g.routing))}</span>
                  <span class="mp-badge">${(g.members || g.models || []).length} 个成员</span>
                  ${(g.matched || []).length ? `<span class="mp-badge">${g.matched.length} 个模式匹配</span>` : ''}
                  ${g.enabled ? '' : '<span class="mp-badge mp-badge-amber">组已停用</span>'}
                </div>
                <div class="mono mt-1 flex items-center gap-1.5 text-[12px] text-muted">
                  <span>${esc(listedRef)}</span>
                  <button class="mp-btn mp-btn-sm mp-btn-ghost h-5 px-1 text-[11px]" data-copy="${esc(listedRef)}">复制</button>
                </div>
                ${g.options?.note ? `<p class="mt-1 mb-0 text-[12px] text-muted">${esc(g.options.note)}</p>` : ''}
              </div>
              <div class="flex flex-none items-center gap-2">
                ${switchHtml(g.enabled, `data-act="toggle-group" data-id="${esc(g.id)}"`)}
              </div>
            </div>
            <div class="mt-3 flex flex-wrap gap-1.5">
              ${(g.members || g.models || []).map((m) => `<span class="mp-badge mono font-normal ${offSet.has(m) ? 'opacity-50 line-through' : ''}" title="${offSet.has(m) ? '组内已停用' : esc(m)}">${window.brandIconHtml ? window.brandIconHtml(m, 12) : ''}${esc(m)}${wMap[m] ? ' ×' + esc(wMap[m]) : ''}</span>`).join('')}
              ${(g.matched || []).map((m) => `<span class="mp-badge mono font-normal" style="border:1px dashed var(--line)" title="由模式自动匹配">${window.brandIconHtml ? window.brandIconHtml(m, 12) : ''}${esc(m)} · 模式</span>`).join('')}
              ${!(g.members || g.models || []).length && !(g.matched || []).length ? '<span class="text-[12px] text-muted">暂无成员</span>' : ''}
            </div>
          </div>
          <div class="flex items-center justify-end gap-1.5 px-4 py-2.5" style="border-top:.5px solid var(--line-2);background:var(--card-2)">
            <button class="mp-btn mp-btn-sm mp-btn-ghost" data-act="preview-group" data-id="${esc(g.id)}">候选预览</button>
            <button class="mp-btn mp-btn-sm mp-btn-ghost" data-act="copy-group" data-id="${esc(g.id)}">复制</button>
            <button class="mp-btn mp-btn-sm" data-act="edit-group" data-id="${esc(g.id)}">编辑</button>
            <button class="mp-btn mp-btn-sm mp-btn-danger" data-act="del-group" data-id="${esc(g.id)}">删除</button>
          </div>
        </div>`;
      }).join('')}</div>` : '<div class="mp-card py-14 text-center text-[12.5px] text-muted">还没有路由组。新建一个分组把多个模型组合在一起，配置路由策略、会话保持和条件规则。</div>'}
    `;

    $('#group-search').oninput = (e) => { state.groupQuery = e.target.value; renderGroups(); };
    $('#btn-new-group').onclick = () => openGroupEditorModal(null);
    $('#grp-try-btn').onclick = () => {
      const m = $('#grp-try-model').value.trim();
      if (m) openGroupPreview(m);
    };
    $('#grp-try-model').onkeydown = (e) => { if (e.key === 'Enter') $('#grp-try-btn').click(); };
  }

  async function openGroupPreview(modelRef) {
    const r = await api('/routing/preview?model=' + encodeURIComponent(modelRef));
    openModal({
      title: '路由候选预览：' + modelRef, hideOk: true, wide: true,
      body: `
        <div class="mb-3 rounded-[9px] bg-pill px-3 py-2.5 text-[12px]">
          <div class="font-medium text-fg">路由策略：<span style="color:var(--accent)">${esc(r.strategyLabel || r.strategy)}</span></div>
          ${r.strategyHint ? `<p class="mt-1 mb-0 leading-relaxed text-muted">${esc(r.strategyHint)}</p>` : ''}
        </div>
        ${r.candidates.length ? `<table class="mp-table"><thead><tr><th>#</th><th>成员</th><th>实际模型</th><th>账号 / 密钥</th><th>窗口 / 价格</th></tr></thead><tbody>${r.candidates.map((c) => `<tr><td class="mono text-muted">${c.rank}</td><td class="mono text-[11.5px]">${esc(c.memberRef)}</td><td class="mono">${esc(c.model)}</td><td>${esc(c.label)}</td><td class="mono text-[11px] text-muted">${c.contextWindow ? (c.contextWindow >= 1000000 ? (c.contextWindow/1000000)+'M' : Math.round(c.contextWindow/1000)+'K') : '—'}${c.price !== undefined ? ' · $' + c.price.toFixed(1) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="m-0 py-4 text-center text-[12.5px] text-muted">当前无可用候选（检查组开关、成员密钥冷却、上下文窗口限制或模式匹配结果）。</p>'}`,
    });
  }

  async function copyGroupById(id) {
    const groups = await api('/groups');
    const g = groups.find((x) => x.id === id);
    if (!g) return toast('未找到该组', 'error');
    const newId = id.replace(/-\d+$/, '') + '-2';
    await api('/groups', { method: 'POST', body: JSON.stringify({ id: newId, name: g.name + ' (副本)', members: g.members || g.models, routing: g.routing, options: g.options, enabled: true }) });
    toast('已复制为 ' + newId);
    loadView('groups');
  }

  async function openGroupEditorModal(groupId) {
    const [groups, meta, catalog] = await Promise.all([api('/groups'), fetchGroupMeta(), fetchModelCatalog()]);
    const g = groupId ? groups.find((x) => x.id === groupId) : null;
    const o = g?.options || {};
    const modelOptions = catalog.filter((m) => !m.id.startsWith('group/')).map((m) => m.id);
    const groupOptions = groups.map((x) => 'group/' + x.id).filter((ref) => !g || ref !== 'group/' + g.id);

    const d = {
      id: g?.id || '',
      name: g?.name || '',
      note: o.note || '',
      listedAs: o.listedAs || '',
      members: [...(g?.members || g?.models || [])],
      match: [...(o.match || [])],
      off: [...(o.off || [])],
      weights: { ...(o.weights || {}) },
      routing: g?.routing || '',
      affinity: o.affinity || '',
      noReroute: Boolean(o.noReroute),
      pick: o.pick || '',
      first: o.first || '',
      rules: structuredCloneSafe(o.rules || []),
      firstToken: o.firstToken || 0,
      patience: o.patience || 0,
      context: o.context || 0,
      output: o.output || 0,
      unlists: Boolean(o.unlists),
      redact: o.redact || 'follow',
    };

    const slugify = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'group';

    const matchClient = (pat, id) => {
      const p = String(pat || '').trim();
      if (!p) return false;
      if (p.startsWith('re:')) { try { return new RegExp(p.slice(3), 'i').test(id) } catch { return false } }
      const re = new RegExp('^' + p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');
      return p === '*' || p === id || re.test(id);
    };

    const strategySelectHtml = () => {
      const known = meta.strategies.map((s) => `<option value="${esc(s.value)}" ${d.routing === s.value ? 'selected' : ''}>${esc(s.label)}（${esc(s.en)}）</option>`).join('');
      const plug = (meta.pluginStrategies || []).length ? `<optgroup label="插件策略">${meta.pluginStrategies.map((s) => `<option value="${esc(s)}" ${d.routing === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</optgroup>` : '';
      return known + plug;
    };

    openModal({
      title: g ? '编辑路由组' : '新建路由组',
      wide: true,
      okText: '保存',
      body: `
        <div class="flex flex-col" id="ged-form">
          <div class="pe-row"><div class="pe-label">名称</div><div class="pe-ctrl"><input id="ged-name" class="mp-input w-full" value="${esc(d.name)}" placeholder="例如 Opus anywhere" /></div></div>
          <div class="pe-row"><div class="pe-label">ID</div><div class="pe-ctrl"><input id="ged-id" class="mp-input mono w-full" value="${esc(d.id)}" placeholder="opus-anywhere" ${g ? 'disabled' : ''} /><div class="mt-1 text-[11.5px] text-muted" id="ged-id-hint"></div></div></div>
          <div class="pe-row"><div class="pe-label">备注</div><div class="pe-ctrl"><input id="ged-note" class="mp-input w-full" value="${esc(d.note)}" placeholder="可选，例如：工作密钥专用池 / 免费额度兜底" /></div></div>
          <div class="pe-row"><div class="pe-label">列表显示名</div><div class="pe-ctrl"><input id="ged-listed" class="mp-input mono w-full" value="${esc(d.listedAs)}" placeholder="留空则按 group/<id> 显示（如 GLM-5.4）" /></div></div>

          <div class="pe-row"><div class="pe-label">模型</div><div class="pe-ctrl">
            <div class="pe-box">
              <div id="ged-members-list"></div>
              <div class="flex flex-wrap items-center gap-2 px-3 py-2.5" style="border-top:.5px solid var(--line-2);background:var(--card-2)">
                <input id="ged-add-input" list="ged-models-dl" class="mp-input mono flex-1 min-w-[180px]" placeholder="筛选或输入 provider/model、group/<id>…" />
                <datalist id="ged-models-dl">${modelOptions.map((m) => `<option value="${esc(m)}"></option>`).join('')}${groupOptions.map((m) => `<option value="${esc(m)}"></option>`).join('')}</datalist>
                <button type="button" class="mp-btn mp-btn-sm mp-btn-primary" id="ged-btn-add-m">添加成员</button>
              </div>
            </div>
            <p class="mt-1.5 mb-0 text-[11.5px] text-muted">用上移/下移调整顺序；「停用」保留成员位置但不发送请求。选「按权重」策略时成员旁可设权重（0.1–1000）。</p>
          </div></div>

          <div class="pe-row"><div class="pe-label">按模式匹配</div><div class="pe-ctrl">
            <div class="flex items-center gap-2">
              <input id="ged-match-input" class="mp-input mono flex-1" placeholder="例如 openrouter/*:free 或 re:^glm-" />
              <button type="button" class="mp-btn" id="ged-btn-match">添加模式</button>
            </div>
            <div id="ged-patterns" class="mt-1.5 flex flex-wrap gap-1.5"></div>
            <div id="ged-match-preview" class="mt-1 text-[11.5px] text-muted"></div>
          </div></div>

          <div class="pe-row"><div class="pe-label">路由策略</div><div class="pe-ctrl">
            <select id="ged-routing" class="mp-select w-full">${strategySelectHtml()}</select>
            <div class="mt-1.5 rounded-[8px] bg-pill px-3 py-2 text-[11.5px] leading-relaxed text-muted" id="ged-strat-hint"></div>
          </div></div>

          <div class="pe-row" id="ged-pick-row" style="display:none"><div class="pe-label">手动成员</div><div class="pe-ctrl"><select id="ged-pick" class="mp-select w-full mono"></select><p class="mt-1 mb-0 text-[11.5px] text-muted">所有请求发往选中的成员；它不回复时其他成员不会接管。</p></div></div>

          <div class="pe-row"><div class="pe-label">会话保持</div><div class="pe-ctrl">
            <select id="ged-affinity" class="mp-select w-full">${meta.affinity.map((a) => `<option value="${esc(a.value)}" ${d.affinity === a.value ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</select>
            <div class="mt-1 text-[11.5px] text-muted" id="ged-aff-hint"></div>
            <label id="ged-noreroute-wrap" class="mt-2 flex items-center gap-2 text-[12px] text-fg2" style="display:none"><input type="checkbox" id="ged-noreroute" class="pe-check" ${d.noReroute ? 'checked' : ''} />原绑定账号不可用时拒绝请求（提示新开对话，不自动改派）</label>
          </div></div>

          <div class="pe-row"><div class="pe-label">规则</div><div class="pe-ctrl">
            <div id="ged-rules-list" class="flex flex-col gap-1.5"></div>
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              <select id="ged-rule-kind" class="mp-select"><option value="tokens">Token 数 ≥</option><option value="images">含图片</option><option value="agents">来自 Agent</option></select>
              <input id="ged-rule-val" class="mp-input w-[120px]" placeholder="数值 / agent 名" />
              <select id="ged-rule-use" class="mp-select mono max-w-[220px]"></select>
              <button type="button" class="mp-btn mp-btn-sm" id="ged-btn-rule">+ 添加规则</button>
            </div>
            <p class="mt-1.5 mb-0 text-[11px] text-muted">按顺序匹配第一条满足条件的规则，把请求优先发往目标成员（或备用成员）。</p>
          </div></div>

          <div class="pe-row"><div class="pe-label">高级</div><div class="pe-ctrl">
            <details class="rounded-[9px] bg-pill px-3 py-2.5">
              <summary class="cursor-pointer text-[12.5px] font-medium text-fg">高级设置（置顶、超时、耐心重试、窗口与脱敏）</summary>
              <div class="mt-3 flex flex-col gap-3">
                <div><label class="mb-1 block text-[11.5px] text-muted">优先置顶 First（成员 provider/model 或密钥 ID，排最前）</label><input id="ged-first" class="mp-input mono w-full" value="${esc(d.first)}" /></div>
                <div class="grid grid-cols-2 gap-3">
                  <div><label class="mb-1 block text-[11.5px] text-muted">首 Token 超时（秒，0 不限）</label><input id="ged-first-token" type="number" class="mp-input w-full" value="${d.firstToken}" /></div>
                  <div><label class="mb-1 block text-[11.5px] text-muted">失败耐心重试（秒，0 关闭）</label><input id="ged-patience" type="number" class="mp-input w-full" value="${d.patience}" /></div>
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <div><label class="mb-1 block text-[11.5px] text-muted">组上下文窗口（tokens，0 跟随成员）</label><input id="ged-context" type="number" class="mp-input w-full" value="${d.context}" /></div>
                  <div><label class="mb-1 block text-[11.5px] text-muted">最大输出 tokens（0 不限）</label><input id="ged-output" type="number" class="mp-input w-full" value="${d.output}" /></div>
                </div>
                <div class="flex flex-wrap items-center gap-5">
                  <label class="flex items-center gap-2 text-[12.5px]"><input type="checkbox" id="ged-unlists" class="pe-check" ${d.unlists ? 'checked' : ''} />组成员不单独出现在模型列表</label>
                  <label class="flex items-center gap-2 text-[12.5px]">本组脱敏 <select id="ged-redact" class="mp-select"><option value="follow" ${d.redact === 'follow' ? 'selected' : ''}>跟随全局</option><option value="on" ${d.redact === 'on' ? 'selected' : ''}>强制开启</option><option value="off" ${d.redact === 'off' ? 'selected' : ''}>本组关闭</option></select></label>
                </div>
              </div>
            </details>
          </div></div>
        </div>`,
      onMount(body) {
        const $m = (s) => body.querySelector(s);
        const updateHints = () => {
          const effId = d.id || slugify(d.name || $m('#ged-id').value);
          $m('#ged-id-hint').textContent = `Agents 按 ${d.listedAs ? 'group/' + d.listedAs : 'group/' + effId} 选用它`;
          const st = meta.strategies.find((s) => s.value === d.routing);
          $m('#ged-strat-hint').textContent = st ? st.hint : `插件策略 ${d.routing}：由已安装插件的路由策略函数决定成员尝试顺序（异常时回退按列表顺序）。`;
          $m('#ged-pick-row').style.display = d.routing === 'manual' ? 'flex' : 'none';
          const aff = meta.affinity.find((a) => a.value === d.affinity);
          $m('#ged-aff-hint').textContent = aff ? aff.hint : '';
          $m('#ged-noreroute-wrap').style.display = d.affinity === 'strict' ? 'flex' : 'none';
          // refresh rule target select options
          $m('#ged-rule-use').innerHTML = d.members.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('') || '<option value="">先添加成员</option>';
          renderPickOptions();
        };

        const renderPickOptions = () => {
          $m('#ged-pick').innerHTML = d.members.map((m) => `<option value="${esc(m)}" ${d.pick === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
          if (!d.pick && d.members[0]) { d.pick = d.members[0]; $m('#ged-pick').value = d.pick; }
        };

        const renderMembers = () => {
          const box = $m('#ged-members-list');
          if (!d.members.length) { box.innerHTML = '<div class="px-3 py-3 text-[12px] text-muted">尚未添加成员（可添加 provider/model 或嵌套 group/<id>）。</div>'; updateHints(); return; }
          box.innerHTML = d.members.map((m, i) => {
            const off = d.off.includes(m);
            const weightInput = d.routing === 'weight' ? `<label class="flex items-center gap-1 text-[11px] text-muted">权重 <input type="number" step="0.1" min="0.1" max="1000" value="${d.weights[m] ?? 1}" data-mweight="${esc(m)}" class="mp-input h-6 w-[64px] px-1.5 py-0 text-[11px]" /></label>` : '';
            return `<div class="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[12.5px] ${off ? 'opacity-50' : ''}" style="border-bottom:.5px solid var(--line-2)">
              <span class="mono w-5 text-[11px] text-muted">${i + 1}</span>
              ${window.brandIconHtml ? window.brandIconHtml(m, 15) : ''}
              <span class="mono min-w-0 flex-1 truncate text-fg" title="${esc(m)}">${esc(m)}</span>
              ${off ? '<span class="mp-badge mp-badge-amber">已停用</span>' : ''}
              ${weightInput}
              <div class="flex flex-none items-center gap-0.5">
                <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost h-6 px-1.5" data-mmove="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost h-6 px-1.5" data-mmove="${i}" data-dir="1" ${i === d.members.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost h-6 px-1.5 text-[11px]" data-moff="${esc(m)}">${off ? '启用' : '停用'}</button>
                <button type="button" class="mp-btn mp-btn-sm mp-btn-danger h-6 px-1.5 text-[11px]" data-mrm="${esc(m)}">✕</button>
              </div>
            </div>`;
          }).join('');
          box.querySelectorAll('[data-mmove]').forEach((b) => b.onclick = () => {
            const i = Number(b.dataset.mmove), j = i + Number(b.dataset.dir);
            if (j < 0 || j >= d.members.length) return;
            [d.members[i], d.members[j]] = [d.members[j], d.members[i]];
            renderMembers();
          });
          box.querySelectorAll('[data-moff]').forEach((b) => b.onclick = () => {
            const m = b.dataset.moff;
            if (d.off.includes(m)) d.off = d.off.filter((x) => x !== m); else d.off.push(m);
            renderMembers();
          });
          box.querySelectorAll('[data-mrm]').forEach((b) => b.onclick = () => {
            const m = b.dataset.mrm;
            d.members = d.members.filter((x) => x !== m);
            d.off = d.off.filter((x) => x !== m);
            renderMembers();
          });
          box.querySelectorAll('[data-mweight]').forEach((inp) => inp.onchange = () => {
            const v = Number(inp.value);
            if (v > 0) d.weights[inp.dataset.mweight] = Math.min(1000, Math.max(0.1, v));
          });
          updateHints();
        };

        const renderPatterns = () => {
          $m('#ged-patterns').innerHTML = d.match.map((p, i) => `<span class="mp-badge mono font-normal">${esc(p)} <button type="button" data-rmpat="${i}" style="color:var(--red);margin-left:3px">✕</button></span>`).join('');
          $m('#ged-patterns').querySelectorAll('[data-rmpat]').forEach((b) => b.onclick = () => { d.match.splice(Number(b.dataset.rmpat), 1); renderPatterns(); });
          const matchedSet = new Set();
          for (const pat of d.match) for (const id of modelOptions) if (!d.members.includes(id) && matchClient(pat, id)) matchedSet.add(id);
          $m('#ged-match-preview').textContent = d.match.length ? `当前实时匹配到 ${matchedSet.size} 个额外模型${matchedSet.size ? '：' + [...matchedSet].slice(0, 6).join(', ') + (matchedSet.size > 6 ? ' …' : '') : ''}` : '模式会随模型目录变化自动更新组成员，排在显式添加的成员之后。';
        };

        const renderRules = () => {
          const box = $m('#ged-rules-list');
          box.innerHTML = d.rules.map((r, i) => {
            const conds = [];
            if (r.tokens) conds.push('Token ≥ ' + Number(r.tokens).toLocaleString());
            if (r.images) conds.push('含图片');
            if (r.agents?.length) conds.push('Agent: ' + r.agents.join('/'));
            return `<div class="flex items-center justify-between rounded-[7px] bg-pill px-3 py-1.5 text-[12px]"><span><span class="text-muted">${esc(conds.join(' 且 ') || '所有请求')} → </span><code class="mono font-medium text-fg">${esc(r.use)}</code>${r.more?.length ? `<span class="text-muted">（备用：${esc(r.more.join(', '))}）</span>` : ''}</span><button type="button" class="mp-btn mp-btn-sm mp-btn-ghost h-6 px-1.5" data-rrm="${i}">✕</button></div>`;
          }).join('') || '<div class="text-[11.5px] text-muted">未配置条件规则（默认按上面的路由策略走）。</div>';
          box.querySelectorAll('[data-rrm]').forEach((b) => b.onclick = () => { d.rules.splice(Number(b.dataset.rrm), 1); renderRules(); });
          updateHints();
        };

        $m('#ged-name').oninput = () => { if (!g) { $m('#ged-id').value = slugify($m('#ged-name').value); d.id = $m('#ged-id').value; } updateHints(); };
        $m('#ged-id').oninput = () => { d.id = $m('#ged-id').value; updateHints(); };
        $m('#ged-listed').oninput = () => { d.listedAs = $m('#ged-listed').value.trim(); updateHints(); };
        $m('#ged-pick').onchange = () => { d.pick = $m('#ged-pick').value; };

        $m('#ged-btn-add-m').onclick = () => {
          const v = $m('#ged-add-input').value.trim();
          if (!v) return;
          for (const part of v.split(',').map((s) => s.trim()).filter(Boolean)) {
            if (!d.members.includes(part)) d.members.push(part);
          }
          $m('#ged-add-input').value = '';
          renderMembers();
        };
        $m('#ged-add-input').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $m('#ged-btn-add-m').click(); } };

        $m('#ged-btn-match').onclick = () => {
          const v = $m('#ged-match-input').value.trim();
          if (!v) return;
          for (const p of v.split(',').map((s) => s.trim()).filter(Boolean)) if (!d.match.includes(p)) d.match.push(p);
          $m('#ged-match-input').value = '';
          renderPatterns();
        };

        $m('#ged-routing').onchange = () => { d.routing = $m('#ged-routing').value; renderMembers(); };
        $m('#ged-affinity').onchange = () => { d.affinity = $m('#ged-affinity').value; updateHints(); };
        $m('#ged-btn-rule').onclick = () => {
          const kind = $m('#ged-rule-kind').value;
          const use = $m('#ged-rule-use').value;
          const val = $m('#ged-rule-val').value.trim();
          if (!use) return toast('请先给组添加成员再建规则', 'error');
          const r = { use };
          if (kind === 'tokens') r.tokens = Math.max(1, Number(val) || 10000);
          else if (kind === 'images') r.images = true;
          else r.agents = [val || 'claude'];
          d.rules.push(r);
          $m('#ged-rule-val').value = '';
          renderRules();
        };

        renderMembers();
        renderPatterns();
        renderRules();

        // Stash payload builder on body element for onOk
        body._buildPayload = () => {
          const name = $m('#ged-name').value.trim() || '未命名分组';
          const id = g ? g.id : ($m('#ged-id').value.trim() || slugify(name));
          return {
            id,
            name,
            members: d.members,
            routing: $m('#ged-routing').value,
            note: $m('#ged-note').value.trim(),
            listedAs: $m('#ged-listed').value.trim(),
            match: d.match,
            off: d.off,
            weights: d.weights,
            pick: $m('#ged-pick').value || d.pick,
            affinity: $m('#ged-affinity').value,
            noReroute: $m('#ged-noreroute').checked,
            rules: d.rules,
            first: $m('#ged-first').value.trim(),
            firstToken: Number($m('#ged-first-token').value || 0),
            patience: Number($m('#ged-patience').value || 0),
            context: Number($m('#ged-context').value || 0),
            output: Number($m('#ged-output').value || 0),
            unlists: $m('#ged-unlists').checked,
            redact: $m('#ged-redact').value,
          };
        };
      },
      async onOk(body) {
        const payload = body._buildPayload();
        if (!payload.members.length && !payload.match.length) throw new Error('请至少添加一个成员或配置一条按模式匹配规则');
        if (g) {
          await api('/groups/' + encodeURIComponent(g.id), { method: 'PUT', body: JSON.stringify(payload) });
          toast('路由组已保存');
        } else {
          const r = await api('/groups', { method: 'POST', body: JSON.stringify(payload) });
          toast('路由组已创建');
          void r;
        }
        loadView('groups').then(() => {
          const el = document.querySelector(`[data-card-id="${CSS.escape(payload.id)}"]`);
          if (el) el.classList.add('pv-added-flash');
        });
      },
    });
  }

  function structuredCloneSafe(v) {
    try { return JSON.parse(JSON.stringify(v)) } catch { return [] }
  }

  // ---------- Gateway Keys ----------
  async function renderKeys() {
    const keys = await api("/gateway-keys");
    V().innerHTML = `
      <div class="mb-3.5 flex items-center justify-between">
        <p class="m-0 text-[12px] text-muted">密钥完整值仅在签发时展示一次。支持模型通配符（如 <code>anthropic/*</code>）限制、Token 配额与强制脱敏。</p>
        <button class="mp-btn mp-btn-primary" id="btn-new-gk">+ 签发网关密钥</button>
      </div>
      <div class="mp-card overflow-hidden">
        <table class="mp-table">
          <thead><tr><th>名称</th><th>前缀</th><th>允许模型</th><th>配额用量</th><th>脱敏 / 限速</th><th>状态</th><th class="text-right">操作</th></tr></thead>
          <tbody>
            ${
              keys
                .map((k) => {
                  const pct =
                    k.quota_tokens > 0
                      ? Math.min(
                          100,
                          Math.round((k.used_tokens / k.quota_tokens) * 100),
                        )
                      : 0;
                  return `<tr>
                <td class="font-medium text-fg">${esc(k.name)}</td>
                <td class="mono text-muted">${esc(k.token_prefix)}</td>
                <td>${k.models.length ? k.models.map((m) => `<span class="mp-badge mono font-normal">${esc(m)}</span>`).join(" ") : '<span class="text-muted">全部模型</span>'}</td>
                <td style="min-width:140px">${k.quota_tokens > 0 ? `<div class="mp-quota-track mb-1"><div class="mp-quota-fill" style="width:${pct}%;${pct > 80 ? "background:var(--amber)" : ""}"></div></div><div class="text-[11px] text-muted">${(k.used_tokens / 1e6).toFixed(2)}M / ${(k.quota_tokens / 1e6).toFixed(1)}M</div>` : `<span class="mono text-[12px] text-muted">${Number(k.used_tokens).toLocaleString()} tokens</span>`}</td>
                <td><div class="flex flex-wrap gap-1">${k.redact ? '<span class="mp-badge mp-badge-accent">强制脱敏</span>' : ""}${k.rate_limit_rpm > 0 ? `<span class="mp-badge">${k.rate_limit_rpm} RPM</span>` : ""}${!k.redact && !k.rate_limit_rpm ? '<span class="text-muted">—</span>' : ""}</div></td>
                <td>${switchHtml(k.enabled, `data-act="toggle-gk" data-id="${k.id}"`)}</td>
                <td class="text-right whitespace-nowrap"><button class="mp-btn mp-btn-sm" data-act="edit-gk" data-id="${k.id}">编辑</button> <button class="mp-btn mp-btn-sm mp-btn-danger" data-act="del-gk" data-id="${k.id}">撤销</button></td>
              </tr>`;
                })
                .join("") ||
              '<tr><td colspan="7" class="py-12 text-center text-muted">尚未签发网关密钥。当前客户端使用默认口令 petrel 连接。</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    $("#btn-new-gk").onclick = () => openGkModal(null);
    $$('[data-act="edit-gk"]').forEach(
      (b) =>
        (b.onclick = () =>
          openGkModal(keys.find((k) => k.id === b.dataset.id))),
    );
  }

  function openGkModal(g) {
    openModal({
      title: g ? "编辑网关密钥" : "签发网关密钥",
      okText: g ? "保存" : "签发",
      body: `
        <div class="flex flex-col gap-3">
          <div><label class="mb-1 block text-[12px] text-muted">名称（如 Claude Code 工作机）</label><input id="gk-name" class="mp-input w-full" value="${esc(g?.name || "")}" placeholder="我的 Claude Code" /></div>
          <div><label class="mb-1 block text-[12px] text-muted">允许模型通配符（逗号分隔，留空为全部）</label><input id="gk-models" class="mp-input mono w-full" value="${esc((g?.models || []).join(", "))}" placeholder="anthropic/*, openai/gpt-5*" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="mb-1 block text-[12px] text-muted">每分钟请求上限 RPM（0 不限）</label><input id="gk-rpm" type="number" class="mp-input w-full" value="${g?.rate_limit_rpm || 0}" /></div>
            <div><label class="mb-1 block text-[12px] text-muted">Token 配额上限（0 不限）</label><input id="gk-quota" type="number" class="mp-input w-full" value="${g?.quota_tokens || 0}" /></div>
          </div>
          <label class="flex items-center gap-2.5 text-[12.5px] text-fg"><input id="gk-redact" type="checkbox" class="h-4 w-4 accent-[var(--accent)]" ${g?.redact ? "checked" : ""} />强制对这把密钥的请求开启脱敏（无论全局开关如何）</label>
        </div>`,
      async onOk() {
        const payload = {
          name: $("#gk-name").value.trim(),
          models: $("#gk-models")
            .value.split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          rateLimitRpm: Number($("#gk-rpm").value || 0),
          quotaTokens: Number($("#gk-quota").value || 0),
          redact: $("#gk-redact").checked,
        };
        if (g) {
          await api("/gateway-keys/" + encodeURIComponent(g.id), {
            method: "PUT",
            body: JSON.stringify(payload),
          });
          toast("网关密钥已更新");
          loadView("keys");
          return;
        }
        const r = await api("/gateway-keys", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        loadView("keys");
        openModal({
          title: "网关密钥已签发",
          hideOk: true,
          cancelText: "我已保存",
          desc: "请立即复制并妥善保管，关闭此窗口后将无法再次查看完整密钥。",
          body: `<div class="rounded-[9px] bg-pill p-3"><div class="mono flex items-center justify-between gap-2 text-[12.5px] text-fg"><span class="break-all">${esc(r.key)}</span><button class="mp-btn mp-btn-sm" data-copy="${esc(r.key)}">复制</button></div></div>
            <div class="mt-3 rounded-[9px] px-3 py-2.5 text-[12px]" style="background:var(--amber-soft);color:var(--amber)">配置客户端时将 Base URL 指向本网关，API Key 填上面的值。</div>`,
        });
        return false;
      },
    });
  }

  // ---------- Usage ----------
  async function renderUsage() {
    if (!state.maskAccounts) state.maskAccounts = localStorage.getItem('petrel_mask_accounts') === '1';
    if (!window.petrelUsageView) {
      window.petrelUsageView = window.petrelCreateUsageView({ api, toast, esc, openModal, confirmBox, go, state, openEditor: (pid) => openEditorModal(pid), refresh: requestFreshView });
    }
    return window.petrelUsageView.render();
  }

  // ---------- Redact ----------
  async function renderRedact() {
    const r = await api("/redact");
    V().innerHTML = `
      <div class="grid grid-cols-5 gap-4 max-lg:grid-cols-1">
        <div class="col-span-3 mp-card p-5">
          <h2 class="m-0 text-[13.5px] font-semibold">隐私与安全 · 脱敏规则</h2>
          <p class="mt-1 mb-4 text-[12px] text-muted">开启后，文本中的敏感内容在请求发往供应商前替换为不可读占位符，模型回复中的占位符自动换回原文。</p>
          <div class="flex flex-col gap-3">
            ${[
              [
                "rd-enabled",
                "启用本地脱敏",
                "全局开关；关闭时仅对「强制脱敏」的网关密钥生效",
                r.enabled,
              ],
              [
                "rd-secrets",
                "密钥与凭证规则",
                "API Key、GitHub Token、AWS 凭证、JWT、私钥块、密码赋值字段",
                r.secrets,
              ],
              [
                "rd-personal",
                "个人敏感信息",
                "电子邮箱、手机号、身份证号、银行卡号、公网 IP",
                r.personal,
              ],
            ]
              .map(
                ([id, t, d, on]) => `
              <div class="flex items-center justify-between rounded-[9px] bg-pill px-3.5 py-3">
                <div><div class="text-[13px] font-medium text-fg">${t}</div><div class="text-[11.5px] text-muted">${d}</div></div>
                ${switchHtml(on, `id="${id}"`)}
              </div>`,
              )
              .join("")}
          </div>
          <div class="mt-4 flex flex-col gap-3">
            <div><label class="mb-1 block text-[12px] text-muted">自定义敏感词（英文逗号分隔，精确词或词组）</label><input id="rd-words" class="mp-input w-full" value="${esc(r.words.join(", "))}" placeholder="内部项目代号, 客户名称" /></div>
            <div><label class="mb-1 block text-[12px] text-muted">白名单（不脱敏的子串，英文逗号分隔）</label><input id="rd-allow" class="mp-input w-full" value="${esc(r.allow.join(", "))}" placeholder="public@example.com, 127.0.0.1" /></div>
            <div><label class="mb-1 block text-[12px] text-muted">自定义正则规则</label><div id="rd-rules" class="flex flex-wrap gap-1.5">${r.rules.map((x, i) => `<span class="mp-badge mono font-normal" title="${esc(x.pattern)}">${esc(x.kind)}: ${esc(x.pattern)} <button type="button" class="ml-1 text-red" data-del-rule="${i}">✕</button></span>`).join("") || '<span class="text-[12px] text-muted">无自定义正则规则</span>'}</div></div>
            <div class="grid grid-cols-4 gap-2">
              <input id="new-rule-kind" class="mp-input col-span-1" placeholder="类别如 SECRET" />
              <input id="new-rule-pat" class="mp-input mono col-span-2" placeholder="正则表达式，如 user_[0-9]{6}" />
              <button class="mp-btn" id="btn-add-rule">添加规则</button>
            </div>
          </div>
          <div class="mt-5 flex items-center gap-2" style="border-top:.5px solid var(--line-2);padding-top:14px">
            <button class="mp-btn mp-btn-primary" id="btn-save-redact">保存脱敏设置</button>
            <span class="text-[11.5px] text-muted">规则保存在 D1 settings 表，保存后下一请求生效</span>
          </div>
        </div>
        <div class="col-span-2 mp-card h-fit p-5">
          <h2 class="m-0 text-[13.5px] font-semibold">实时预览</h2>
          <p class="mt-1 mb-2.5 text-[12px] text-muted">模拟文本离开网关时的脱敏效果与回程还原。</p>
          <textarea id="rd-sample" rows="5" class="mp-textarea mono w-full">调用上游时请使用密钥 ${"sk"}-live9f8e7d6c5b4a3c2b1d0e9f8a 和联系邮箱 dev@example.org。</textarea>
          <button class="mp-btn mt-2.5 w-full" id="btn-rd-preview">运行脱敏预览</button>
          <div class="mt-3"><div class="mb-1 text-[11.5px] font-medium text-muted">发往上游的内容（脱敏后）</div><pre id="rd-preview-out" class="mono m-0 min-h-[80px] whitespace-pre-wrap rounded-[9px] bg-pill p-3 text-[11.5px] text-fg"></pre></div>
          <div class="mt-2.5 text-[11.5px]" id="rd-roundtrip"></div>
        </div>
      </div>`;
    let localRules = [...r.rules];
    const renderRuleChips = () => {
      $("#rd-rules").innerHTML =
        localRules
          .map(
            (x, i) =>
              `<span class="mp-badge mono font-normal">${esc(x.kind)}: ${esc(x.pattern)} <button type="button" class="ml-1" style="color:var(--red)" data-del-rule="${i}">✕</button></span>`,
          )
          .join("") ||
        '<span class="text-[12px] text-muted">无自定义正则规则</span>';
      $$("#rd-rules [data-del-rule]").forEach(
        (b) =>
          (b.onclick = () => {
            localRules.splice(Number(b.dataset.delRule), 1);
            renderRuleChips();
          }),
      );
    };
    $$("#rd-rules [data-del-rule]").forEach(
      (b) =>
        (b.onclick = () => {
          localRules.splice(Number(b.dataset.delRule), 1);
          renderRuleChips();
        }),
    );
    $("#btn-add-rule").onclick = () => {
      const pattern = $("#new-rule-pat").value.trim();
      if (!pattern) return toast("请填写正则表达式", "error");
      try {
        new RegExp(pattern);
      } catch (e) {
        return toast("正则语法错误：" + e.message, "error");
      }
      localRules.push({
        kind: $("#new-rule-kind").value.trim() || "CUSTOM",
        pattern,
        enabled: true,
      });
      $("#new-rule-pat").value = "";
      renderRuleChips();
    };
    $("#btn-save-redact").onclick = async () => {
      const body = {
        enabled: $("#rd-enabled").getAttribute("aria-checked") === "true",
        secrets: $("#rd-secrets").getAttribute("aria-checked") === "true",
        personal: $("#rd-personal").getAttribute("aria-checked") === "true",
        words: $("#rd-words")
          .value.split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        allow: $("#rd-allow")
          .value.split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        rules: localRules,
      };
      await api("/redact", { method: "PUT", body: JSON.stringify(body) });
      toast("脱敏设置已保存");
    };
    $("#btn-rd-preview").onclick = async () => {
      const settings = {
        enabled: true,
        secrets: $("#rd-secrets").getAttribute("aria-checked") === "true",
        personal: $("#rd-personal").getAttribute("aria-checked") === "true",
        words: $("#rd-words")
          .value.split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        allow: $("#rd-allow")
          .value.split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        rules: localRules,
      };
      const res = await api("/redact/preview", {
        method: "POST",
        body: JSON.stringify({ text: $("#rd-sample").value, settings }),
      });
      $("#rd-preview-out").textContent = res.masked;
      $("#rd-roundtrip").innerHTML =
        res.restored === $("#rd-sample").value
          ? '<span class="mp-badge mp-badge-green">✓ 还原校验一致，模型回复可完整恢复原文</span>'
          : '<span class="mp-badge mp-badge-amber">还原与原文有差异</span>';
    };
    $("#btn-rd-preview").click();
  }

  // ---------- Plugins ----------
  async function renderPlugins() {
    const [p, quotas] = await Promise.all([
      api("/plugins"),
      api("/plugins/quotas").catch(() => ({ data: [] })),
    ]);
    V().innerHTML = `
      <div class="mp-card mb-4 p-5">
        <h2 class="m-0 text-[13.5px] font-semibold">插件供应商登录</h2>
        <p class="mt-1 mb-3 text-[12px] text-muted">支持 API Key 方式直接登录，或 OAuth 授权方式（auto 后台轮询或 code 粘贴回调）。登录信息保存在 D1。</p>
        <div class="flex flex-wrap items-center gap-2">
          <input id="pl-pid" list="pl-pid-list" class="mp-input mono w-[220px]" placeholder="供应商 id，如 acme" />
          <datalist id="pl-pid-list">${Object.keys(p.providerConfigs)
            .map((k) => `<option value="${esc(k)}"></option>`)
            .join("")}</datalist>
          <input id="pl-key" class="mp-input mono flex-1 min-w-[200px]" type="password" placeholder="API Key（OAuth 方式可留空点登录）" />
          <button class="mp-btn mp-btn-primary" id="btn-pl-login">登录</button>
          <button class="mp-btn" id="btn-reload-quota">刷新套餐额度</button>
        </div>
      </div>
      ${
        quotas.data?.length
          ? `<div class="mb-4 grid grid-cols-2 gap-3.5 max-md:grid-cols-1">${quotas.data
              .map(
                (q) => `
        <div class="mp-card p-4">
          <div class="flex items-center justify-between"><div class="font-semibold text-fg">${esc(q.provider)} <span class="ml-1 font-normal text-muted">${esc(q.account)}</span></div>${q.plan ? `<span class="mp-badge mp-badge-accent">${esc(q.plan)}</span>` : ""}</div>
          ${
            q.error
              ? `<p class="mt-2 mb-0 text-[12px]" style="color:var(--red)">${esc(q.error)}</p>`
              : (q.windows || [])
                  .map((w) => {
                    const used =
                      w.used !== undefined
                        ? Number(w.used)
                        : w.limit
                          ? (w.amount / w.limit) * 100
                          : 0;
                    const bal = w.balance !== undefined;
                    return `<div class="mt-3"><div class="mb-1 flex justify-between text-[11.5px]"><span class="text-fg2">${esc(w.name)}</span><span class="text-muted">${bal ? "剩余 " + (w.balanceText || w.balance) : w.display ? esc(w.display) : Number(used).toFixed(0) + "%"}</span></div><div class="mp-quota-track"><div class="mp-quota-fill" style="width:${Math.min(100, Math.max(2, used))}%;${used > 80 ? "background:var(--amber)" : ""}"></div></div></div>`;
                  })
                  .join("") ||
                '<p class="mt-2 mb-0 text-[12px] text-muted">未返回额度窗口</p>'
          }
        </div>`,
              )
              .join("")}</div>`
          : ""
      }
      <h2 class="mt-2 mb-2.5 text-[13px] font-medium text-muted">已打包插件（源码变更后需重新 build / deploy；开关和选项即时生效）</h2>
      ${
        p.sources.length
          ? `<div class="flex flex-col gap-3">${p.sources
              .map(
                (s) => `
        <div class="mp-card p-4">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">${s.icon && (String(s.icon).startsWith("https://") || String(s.icon).startsWith("data:image/")) ? `<img src="${esc(s.icon)}" alt="" style="width:18px;height:18px;border-radius:4px;object-fit:contain" referrerpolicy="no-referrer"/>` : ""}<span class="font-semibold text-fg">${esc(s.displayName || s.name)}</span><span class="mono text-[11px] text-muted">v${esc(s.version)}</span>
                ${s.providers.length ? '<span class="mp-badge mp-badge-accent">供应商</span>' : ""}${s.middleware ? '<span class="mp-badge">中间件</span>' : ""}${s.strategies.length ? '<span class="mp-badge">路由策略</span>' : ""}${s.hooks ? '<span class="mp-badge">请求钩子</span>' : ""}
              </div>
              ${s.providers.length ? `<div class="mt-1.5 text-[12px] text-muted">提供供应商：<code>${s.providers.map(esc).join(", ")}</code></div>` : ""}
              ${s.strategies.length ? `<div class="mt-1 text-[12px] text-muted">注册策略：<code>${s.strategies.map(esc).join(", ")}</code></div>` : ""}
            </div>
            <div class="flex flex-none items-center gap-2">
              <button class="mp-btn mp-btn-sm" data-act="plugin-opts" data-name="${esc(s.name)}" data-opts='${esc(JSON.stringify(s.options || {}))}'>选项 JSON</button>
              ${switchHtml(!s.off, `data-act="toggle-plugin" data-name="${esc(s.name)}"`)}
            </div>
          </div>
          ${s.error ? `<div class="mt-3 rounded-[8px] px-3 py-2 text-[12px]" style="background:var(--red-soft);color:var(--red)">加载错误：${esc(s.error)}</div>` : ""}
        </div>`,
              )
              .join("")}</div>`
          : '<div class="mp-card py-12 text-center text-[12.5px] text-muted">尚未打包插件。将插件文件夹复制到 <code>plugins/</code> 目录或在根目录 <code>bun add</code> 插件包后运行 <code>bun run build</code> 即可一起打包。</div>'
      }
    `;
    $("#btn-pl-login").onclick = async () => {
      const pid = $("#pl-pid").value.trim(),
        key = $("#pl-key").value.trim();
      if (!pid) return toast("请填写供应商 id", "error");
      try {
        const r = await api("/plugins/" + encodeURIComponent(pid) + "/login", {
          method: "POST",
          body: JSON.stringify(key ? { key } : { method: 0 }),
        });
        if (r.url) {
          window.open(r.url, "_blank", "noopener");
          if (r.status === "code_required" && r.loginId) {
            openModal({
              title: "完成 OAuth 授权登录",
              okText: "提交授权码",
              desc:
                r.instructions || "请在打开的页面登录后将授权码粘贴到下方。",
              body: `<input id="oauth-code" class="mp-input mono w-full" placeholder="粘贴授权码 code" />`,
              async onOk() {
                await api(
                  "/plugins/login/" +
                    encodeURIComponent(r.loginId) +
                    "/complete",
                  {
                    method: "POST",
                    body: JSON.stringify({
                      code: $("#oauth-code").value.trim(),
                    }),
                  },
                );
                toast("OAuth 登录成功");
                loadView("plugins");
              },
            });
          } else toast("已发起 OAuth 登录，请在浏览器完成授权");
        } else {
          toast("登录成功并已保存账号");
          loadView("plugins");
        }
      } catch (e) {
        toast(e.message, "error");
      }
    };
    $("#btn-reload-quota").onclick = () => renderPlugins();
  }

  // ---------- MCP Tools ----------
  async function renderMcp() {
    const m = await api("/mcp-tools");
    state.toolMap = new Map(m.tools.map((t) => [t.name, t]));
    const draw = () => {
      const q = state.mcpQuery.toLowerCase();
      const tools = m.tools.filter(
        (t) =>
          !q ||
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q),
      );
      $("#mcp-tool-rows").innerHTML =
        tools
          .map((t) => {
            const req = t.inputSchema?.required || [];
            return `<tr>
          <td class="mono font-medium text-fg">${esc(t.name)}</td>
          <td><span class="mp-badge">${esc(t.plugin)}</span></td>
          <td class="text-fg2">${esc(t.description)}</td>
          <td class="text-[11.5px] text-muted">${
            Object.keys(t.inputSchema?.properties || {})
              .map(
                (k) =>
                  `<span class="mono">${esc(k)}${req.includes(k) ? "*" : ""}</span>`,
              )
              .join(", ") || "无参数"
          }</td>
          <td class="text-right"><button class="mp-btn mp-btn-sm" data-try-tool="${esc(t.name)}">在线试用</button></td>
        </tr>`;
          })
          .join("") ||
        '<tr><td colspan="5" class="py-12 text-center text-muted">没有匹配的 MCP 工具。安装带 tool 钩子的插件后会自动列出。</td></tr>';
      $$("[data-try-tool]").forEach(
        (b) => (b.onclick = () => openTryToolModal(b.dataset.tryTool, token)),
      );
    };
    const origin = location.origin;
    V().innerHTML = `
      <div class="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <div class="mp-card p-5">
          <div class="flex items-center justify-between"><h2 class="m-0 text-[13.5px] font-semibold">Streamable HTTP</h2><span class="mp-badge mp-badge-green">推荐</span></div>
          <p class="mt-1 mb-2.5 text-[12px] text-muted">现代客户端使用单端点 HTTP POST + SSE，无状态易扩展。</p>
          <div class="rounded-[8px] bg-pill px-3 py-2.5 mono flex items-center justify-between gap-2 text-[11.5px]"><span class="break-all">${esc(m.endpoints.streamableHttp)}</span><button class="mp-btn mp-btn-sm mp-btn-ghost" data-copy="${esc(m.endpoints.streamableHttp)}">复制</button></div>
          <div class="mono mt-2.5 rounded-[8px] bg-pill p-3 text-[11px] leading-relaxed text-fg2">claude mcp add --transport http petrel-tools ${esc(m.endpoints.streamableHttp)} --header "Authorization: Bearer petrel"</div>
        </div>
        <div class="mp-card p-5">
          <div class="flex items-center justify-between"><h2 class="m-0 text-[13.5px] font-semibold">经典 HTTP + SSE</h2><span class="mp-badge">双通道</span></div>
          <p class="mt-1 mb-2.5 text-[12px] text-muted">传统客户端走 SSE 长连接 + POST messages 端点（基于 D1 队列跨实例投递）。</p>
          <div class="rounded-[8px] bg-pill px-3 py-2.5 mono flex items-center justify-between gap-2 text-[11.5px]"><span class="break-all">${esc(m.endpoints.httpSse)}</span><button class="mp-btn mp-btn-sm mp-btn-ghost" data-copy="${esc(m.endpoints.httpSse)}">复制</button></div>
          <div class="mono mt-2.5 rounded-[8px] bg-pill p-3 text-[11px] leading-relaxed text-fg2">claude mcp add --transport sse petrel-tools ${esc(m.endpoints.httpSse)} --header "Authorization: Bearer petrel"</div>
        </div>
      </div>
      <div class="mp-card mt-4 overflow-hidden">
        <div class="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
          <h2 class="m-0 text-[13.5px] font-semibold">插件工具列表（${m.tools.length}）</h2>
          <input id="mcp-search" class="mp-input w-[260px]" placeholder="搜索工具…" value="${esc(state.mcpQuery)}" />
        </div>
        <div class="overflow-x-auto"><table class="mp-table">
          <thead><tr><th>工具名</th><th>来源</th><th>描述</th><th>参数 (* 必填)</th><th class="text-right">调试</th></tr></thead>
          <tbody id="mcp-tool-rows"></tbody>
        </table></div>
      </div>`;
    $("#mcp-search").oninput = (e) => {
      state.mcpQuery = e.target.value;
      draw();
    };
    draw();
    void origin;
  }

  function openTryToolModal(name, adminToken) {
    const t = state.toolMap.get(name);
    if (!t) return;
    const props = t.inputSchema?.properties || {};
    const req = t.inputSchema?.required || [];
    const fields = Object.entries(props);
    const fieldHtml = fields.length
      ? fields
          .map(([k, p]) => {
            const label = `${k}${req.includes(k) ? " *" : ""} — ${p.description || p.type || ""}`;
            if (p.enum)
              return `<div><label class="mb-1 block text-[12px] text-muted">${esc(label)}</label><select class="mp-select w-full" data-targ="${esc(k)}" data-t="${esc(p.type || "string")}">${p.enum.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("")}</select></div>`;
            if (p.type === "boolean")
              return `<label class="flex items-center gap-2 text-[12.5px]"><input type="checkbox" class="accent-[var(--accent)]" data-targ="${esc(k)}" data-t="boolean" />${esc(label)}</label>`;
            if (p.type === "object" || p.type === "array")
              return `<div><label class="mb-1 block text-[12px] text-muted">${esc(label)}（JSON）</label><textarea rows="3" class="mp-textarea mono w-full" data-targ="${esc(k)}" data-t="${esc(p.type)}" placeholder="{}"></textarea></div>`;
            return `<div><label class="mb-1 block text-[12px] text-muted">${esc(label)}</label><input class="mp-input mono w-full" data-targ="${esc(k)}" data-t="${esc(p.type || "string")}" placeholder="${esc(p.type || "string")}" /></div>`;
          })
          .join("")
      : '<p class="m-0 text-[12px] text-muted">该工具无需参数，点击下方执行直接运行。</p>';

    openModal({
      title: "试用工具：" + name,
      stayOpen: true,
      okText: "运行工具",
      wide: true,
      body: `<div class="flex flex-col gap-3">${fieldHtml}<div class="mt-2"><div class="mb-1 text-[11.5px] text-muted">MCP 返回结果</div><pre id="try-result" class="mono m-0 max-h-[300px] overflow-auto rounded-[9px] bg-pill p-3 text-[11.5px] text-fg2">尚未运行</pre></div></div>`,
      async onOk(body) {
        const args = {};
        for (const el of $$("[data-targ]", body)) {
          const k = el.dataset.targ,
            type = el.dataset.t;
          const val = el.type === "checkbox" ? el.checked : el.value;
          if (val === "" && type !== "string") continue;
          args[k] =
            type === "number"
              ? Number(val)
              : type === "object" || type === "array"
                ? JSON.parse(val || (type === "array" ? "[]" : "{}"))
                : val;
        }
        const res = await fetch("/mcp/petrel/tools", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + adminToken,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: Date.now(),
            method: "tools/call",
            params: { name, arguments: args },
          }),
        });
        const json = await res.json();
        $("#try-result").textContent = JSON.stringify(
          json.result || json.error || json,
          null,
          2,
        );
        return false;
      },
    });
  }

  // ---------- Checkin ----------
  async function renderCheckin() {
    const c = await api("/checkin");
    const badgeFor = (o) =>
      ({
        claimed: "mp-badge-green",
        done: "mp-badge-green",
        failed: "mp-badge-red",
        captcha: "mp-badge-amber",
        action_required: "mp-badge-amber",
      })[o] || "";
    V().innerHTML = `
      <div class="mp-card mb-4 p-5">
        <div class="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div class="flex items-center gap-3"><h2 class="m-0 text-[13.5px] font-semibold">每日定时自动签到</h2>${switchHtml(c.settings.enabled, 'id="ci-master"')}</div>
            <p class="mt-1.5 mb-0 text-[12px] text-muted">Cron 每小时第 13 分钟触发；按北京时间日期去重（已成功当天不再重复领取），失败账号稍后自动重试（每天最多 4 次）。</p>
          </div>
          <button class="mp-btn mp-btn-primary" id="btn-run-all-ci">立即签到全部</button>
        </div>
        ${c.lastRun ? `<div class="mt-3 rounded-[8px] bg-pill px-3 py-2 text-[12px] text-muted">上次执行：${new Date(c.lastRun.at).toLocaleString()} · 本次跑了 ${c.lastRun.count} 个账号</div>` : ""}
      </div>
      <div class="mp-card overflow-hidden">
        <div class="px-4 pt-3.5 pb-2 text-[13.5px] font-semibold">支持签到的插件账号（${c.accounts.length}）</div>
        <div class="overflow-x-auto"><table class="mp-table">
          <thead><tr><th>供应商</th><th>账号</th><th>自动签到</th><th>最近日期</th><th>最近结果</th><th class="text-right">操作</th></tr></thead>
          <tbody>${
            c.accounts
              .map((a) => {
                const r = a.lastCheckinResult;
                return `<tr>
              <td class="mono font-medium">${esc(a.provider)}</td>
              <td>${esc(a.label)}</td>
              <td><button class="mp-badge ${a.included ? "mp-badge-green" : ""}" data-act="ci-override" data-kid="${a.keyId}" data-inc="${a.included}">${a.included ? "参与" : "已排除"}</button></td>
              <td class="mono text-muted">${esc(a.lastCheckinDate || "从未")}</td>
              <td>${r ? `<span class="mp-badge ${badgeFor(r.outcome)}">${esc(r.outcome)}</span> ${r.credit !== undefined ? `<span class="ml-1 text-[11.5px] text-muted">+${r.credit} 积分${r.streak ? " · 连签 " + r.streak + " 天" : ""}</span>` : ""}` : '<span class="text-muted">—</span>'}</td>
              <td class="text-right"><button class="mp-btn mp-btn-sm" data-act="ci-one" data-pid="${esc(a.provider)}" data-kid="${a.keyId}">立即签到</button></td>
            </tr>`;
              })
              .join("") ||
            '<tr><td colspan="6" class="py-12 text-center text-muted">暂无声明 auth.checkin 钩子的插件或登录账号。</td></tr>'
          }</tbody>
        </table></div>
      </div>`;

    $("#ci-master").onclick = async () => {
      const next = $("#ci-master").getAttribute("aria-checked") !== "true";
      $("#ci-master").setAttribute("aria-checked", String(next));
      await api("/checkin", {
        method: "PUT",
        body: JSON.stringify({ enabled: next }),
      });
      toast(next ? "已开启定时自动签到" : "已关闭定时自动签到");
    };
    $("#btn-run-all-ci").onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "签到中…";
      try {
        const r = await api("/checkin/run", {
          method: "POST",
          body: JSON.stringify({ force: true }),
        });
        toast(`签到完成：执行 ${r.ran} 个账号，跳过 ${r.skipped} 个`);
        renderCheckin();
      } catch (err) {
        toast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "立即签到全部";
      }
    };
    $$('[data-act="ci-one"]').forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          b.textContent = "签到中…";
          try {
            const r = await api(
              "/plugins/" +
                encodeURIComponent(b.dataset.pid) +
                "/accounts/" +
                encodeURIComponent(b.dataset.kid) +
                "/checkin",
              { method: "POST" },
            );
            toast(
              `${b.dataset.pid} 签到结果：${r.outcome}${r.credit !== undefined ? "（+" + r.credit + " 积分）" : ""}`,
              r.outcome === "failed" ? "error" : "ok",
            );
          } catch (e) {
            toast(e.message, "error");
          }
          renderCheckin();
        }),
    );
    $$('[data-act="ci-override"]').forEach(
      (b) =>
        (b.onclick = async () => {
          const overrides = {
            ...c.settings.accountOverrides,
            [b.dataset.kid]: b.dataset.inc !== "true" ? false : true,
          };
          // b.dataset.inc === 'true' means currently included -> clicking excludes (false); otherwise include (true)
          overrides[b.dataset.kid] = b.dataset.inc !== "true";
          await api("/checkin", {
            method: "PUT",
            body: JSON.stringify({ accountOverrides: overrides }),
          });
          renderCheckin();
        }),
    );
  }

  // ---------- Prefs modal & global handlers ----------
  function openPrefs(msg) {
    $("#prefs-mask").classList.remove("hidden");
    $("#input-admin-token").value = token;
    $("#prefs-status-line").textContent =
      msg || "点击「测试连接并保存」验证令牌并写入浏览器存储。";
  }
  function closePrefs() {
    $("#prefs-mask").classList.add("hidden");
  }

  function applyThemeOpt(opt) {
    localStorage.setItem("petrel_theme", opt);
    document.documentElement.dataset.themeOpt = opt;
    const dark =
      opt === "dark" ||
      (opt === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    $$("[data-theme-opt]").forEach((b) =>
      b.classList.toggle("on", b.dataset.themeOpt === opt),
    );
  }

  $("#btn-prefs").onclick = () => openPrefs();
  $("#btn-close-prefs").onclick = closePrefs;
  $("#btn-cancel-prefs").onclick = closePrefs;
  $("#prefs-mask").onclick = (e) => {
    if (e.target.id === "prefs-mask") closePrefs();
  };
  $("#btn-save-prefs").onclick = async () => {
    const t = $("#input-admin-token").value.trim();
    try {
      const r = await fetch("/api/overview", {
        headers: { authorization: "Bearer " + t },
      });
      if (!r.ok) throw new Error("HTTP " + r.status + "（令牌验证失败）");
      token = t;
      localStorage.setItem("petrel_admin_token", token);
      clearApiCache();
      closePrefs();
      toast("连接成功，令牌已保存");
      loadView(current);
    } catch (e) {
      $("#prefs-status-line").textContent = "连接失败：" + e.message;
    }
  };
  $$("[data-theme-opt]").forEach(
    (b) => (b.onclick = () => applyThemeOpt(b.dataset.themeOpt)),
  );
  applyThemeOpt(localStorage.getItem("petrel_theme") || "system");

  $("#btn-refresh").onclick = () => { requestFreshView(); loadView(current); };
  $("#btn-back").onclick = () => {
    navHistory.pop();
    const prev = navHistory.pop() || "overview";
    go(prev);
  };
  $$(".nav-row[data-nav]").forEach((b) =>
    b.addEventListener("click", () => go(b.dataset.nav)),
  );

  // Delegated clicks for dynamically rendered elements
  document.addEventListener("click", async (e) => {
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      copyText(copyBtn.dataset.copy);
      return;
    }
    const navBtn = e.target.closest("button[data-nav]");
    if (navBtn && navBtn.classList.contains("mp-btn")) {
      go(navBtn.dataset.nav);
      return;
    }
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    const id = el.dataset.id || "";
    try {
      if (act === "open-add-sheet") {
        state.addingProvider = true;
        state.presetQuery = "";
        loadView("providers");
        return;
      }
      if (act === "edit-prov") {
        openEditorModal(id, {});
        return;
      } else if (act === "fetch-prov-models") {
        el.disabled = true; const prevT = el.textContent; el.textContent = "拉取中…";
        try {
          const r = await api("/providers/" + encodeURIComponent(id) + "/fetch-models", { method: "POST", body: "{}" });
          toast(`已获取 ${r.fetchedCount} 个模型`);
          loadView("providers");
        } catch (err) {
          toast("获取模型失败：" + err.message, "error");
          el.disabled = false; el.textContent = prevT;
        }
        return;
      } else if (act === "toggle-prov") {
        const next = el.getAttribute("aria-checked") !== "true";
        el.setAttribute("aria-checked", String(next));
        await api("/providers/" + encodeURIComponent(id), {
          method: "PUT",
          body: JSON.stringify({ enabled: next }),
        });
        toast(next ? "供应商已启用" : "供应商已停用");
        loadView("providers");
      } else if (act === "del-prov") {
        confirmBox(
          "删除供应商",
          `确定删除供应商 ${id}？其下所有 API Key 也会一并删除。`,
          async () => {
            await api("/providers/" + encodeURIComponent(id), {
              method: "DELETE",
            });
            toast("已删除");
            loadView("providers");
          },
        );
      } else if (act === "test-prov") {
        el.disabled = true;
        el.textContent = "测试中…";
        try {
          const r = await api(
            "/providers/" + encodeURIComponent(id) + "/test",
            { method: "POST", body: "{}" },
          );
          if (r.ok) toast(`测试通过（${r.ms} ms）`);
          else
            toast(
              "测试未通过：" +
                JSON.stringify(r.response?.error || r.response).slice(0, 120),
              "error",
            );
        } finally {
          el.disabled = false;
          el.textContent = "测试";
        }
      } else if (act === "add-key" || act === "login-prov") {
        openModal({
          title: "添加 API Key — " + id,
          okText: "添加",
          body: `<div class="flex flex-col gap-3"><div><label class="mb-1 block text-[12px] text-muted">API Key</label><input id="nk-key" type="password" class="mp-input mono w-full" placeholder="sk-…" /></div><div class="grid grid-cols-2 gap-3"><div><label class="mb-1 block text-[12px] text-muted">标签（可选）</label><input id="nk-label" class="mp-input w-full" placeholder="账号名 / 备注" /></div><div><label class="mb-1 block text-[12px] text-muted">优先级（越大越优先）</label><input id="nk-pri" type="number" class="mp-input w-full" value="0" /></div></div></div>`,
          async onOk() {
            const k = $("#nk-key").value.trim();
            if (!k) throw new Error("API Key 不能为空");
            await api("/providers/" + encodeURIComponent(id) + "/keys", {
              method: "POST",
              body: JSON.stringify({
                key: k,
                label: $("#nk-label").value.trim() || undefined,
                priority: Number($("#nk-pri").value || 0),
              }),
            });
            state.openKeyProviders.add(id);
            toast("API Key 已添加");
            loadView("providers");
          },
        });
      } else if (act === "expand-prov") {
        const box = document.getElementById("kpanel-" + CSS.escape(id));
        const show = box?.classList.contains("hidden");
        box?.classList.toggle("hidden", !show);
        el.textContent = show ? "▾" : "▸";
        if (show) {
          state.openKeyProviders.add(id);
          loadKeyPanel(id);
        } else state.openKeyProviders.delete(id);
      } else if (act === "toggle-key") {
        const next = el.getAttribute("aria-checked") !== "true";
        el.setAttribute("aria-checked", String(next));
        await api("/keys/" + encodeURIComponent(id), {
          method: "PUT",
          body: JSON.stringify({ enabled: next }),
        });
      } else if (act === "uncool-key") {
        await api("/keys/" + encodeURIComponent(id), {
          method: "PUT",
          body: JSON.stringify({ cooldownUntil: 0 }),
        });
        toast("冷却已清除");
        loadKeyPanel(el.dataset.pid);
      } else if (act === "del-key") {
        confirmBox("删除密钥", "确定删除这个上游 API Key 吗？", async () => {
          await api("/keys/" + encodeURIComponent(id), { method: "DELETE" });
          loadKeyPanel(el.dataset.pid);
          toast("密钥已删除");
        });
      } else if (act === "toggle-group") {
        const next = el.getAttribute("aria-checked") !== "true";
        el.setAttribute("aria-checked", String(next));
        await api("/groups/" + encodeURIComponent(id), { method: "PUT", body: JSON.stringify({ enabled: next }) });
        toast(next ? "路由组已启用" : "路由组已停用");
        if (current === "groups") renderGroups();
      } else if (act === "edit-group") {
        await openGroupEditorModal(id);
      } else if (act === "preview-group") {
        await openGroupPreview("group/" + id);
      } else if (act === "copy-group") {
        await copyGroupById(id);
      } else if (act === "del-group") {
        confirmBox(
          "删除路由组",
          `确定删除路由组 ${id} 吗？引用它的模型地址将不可用。`,
          async () => {
            await api("/groups/" + encodeURIComponent(id), { method: "DELETE" });
            toast("路由组已删除");
            loadView("groups");
          },
        );
      } else if (act === "toggle-gk") {
        const next = el.getAttribute("aria-checked") !== "true";
        el.setAttribute("aria-checked", String(next));
        await api("/gateway-keys/" + encodeURIComponent(id), {
          method: "PUT",
          body: JSON.stringify({ enabled: next }),
        });
      } else if (act === "del-gk") {
        confirmBox(
          "撤销网关密钥",
          "撤销后使用这把密钥的客户端将立即无法调用网关。确定撤销？",
          async () => {
            await api("/gateway-keys/" + encodeURIComponent(id), {
              method: "DELETE",
            });
            toast("已撤销");
            loadView("keys");
          },
        );
      } else if (act === "toggle-plugin") {
        const enable = el.getAttribute("aria-checked") !== "true";
        el.setAttribute("aria-checked", String(enable));
        await api("/plugins/" + encodeURIComponent(el.dataset.name), {
          method: "PUT",
          body: JSON.stringify({ off: !enable }),
        });
        toast(enable ? "插件已启用" : "插件已停用");
      } else if (act === "plugin-opts") {
        let initial = "{}";
        try {
          initial = JSON.stringify(
            JSON.parse(el.dataset.opts || "{}"),
            null,
            2,
          );
        } catch {}
        const name = el.dataset.name;
        openModal({
          title: "插件选项 — " + name,
          okText: "保存选项",
          body: `<textarea id="p-opts-ta" rows="8" class="mp-textarea mono w-full">${esc(initial)}</textarea><p class="mt-2 mb-0 text-[11.5px] text-muted">保存后写入 D1，从下一个请求起传给插件 ctx.options / magpie.options。</p>`,
          async onOk() {
            const v = JSON.parse($("#p-opts-ta").value || "{}");
            await api("/plugins/" + encodeURIComponent(name), {
              method: "PUT",
              body: JSON.stringify({ options: v }),
            });
            toast("插件选项已保存");
          },
        });
      }
    } catch (err) {
      toast(err.message, "error");
    }
  });

  $("#side-endpoint").textContent = location.host;
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-act]") || e.target.closest("#editor-modal-root")) return;
    const row = e.target.closest("[data-row-prov]");
    if (row) openEditorModal(row.dataset.rowProv, {});
  });

  const initialHash = location.hash.replace(/^#\/?/, "");
  if (window.petrelCreateOAuth) {
    window.petrelOAuth = window.petrelCreateOAuth({
      api, toast, esc,
      onDone: () => { state.addingProvider = false; loadView('providers'); },
    });
  }
  const startView = META[initialHash] ? initialHash : "overview";
  setNavChrome(startView, true);
  loadView(startView);
})();
