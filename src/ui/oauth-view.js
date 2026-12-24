/* petrel Subscription OAuth flow modal (ChatGPT Codex & Claude Pro/Max) */
window.petrelCreateOAuth = function createOAuthView(ctx) {
  const { api, toast, esc, onDone } = ctx
  let rootEl = null
  let pollTimer = null
  let currentLoginId = ''
  let stopped = false

  function brandLogo(kind, size) {
    const s = size || 22
    const text = kind === 'codex' ? 'OpenAI ChatGPT' : 'Claude Anthropic'
    if (window.brandIconHtml) {
      const h = window.brandIconHtml(text, s)
      if (h) return h
    }
    const bg = kind === 'codex' ? '#10a37f' : '#d97757'
    const letter = kind === 'codex' ? 'O' : 'C'
    return `<span style="display:inline-flex;width:${s}px;height:${s}px;border-radius:7px;background:${bg};color:#fff;align-items:center;justify-content:center;font-weight:700;font-size:${Math.round(s * 0.55)}px">${letter}</span>`
  }

  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null }
  }

  function closeModal() {
    stopped = true
    stopPoll()
    currentLoginId = ''
    if (rootEl) { rootEl.remove(); rootEl = null }
  }

  function shell(innerHtml) {
    if (!rootEl) {
      rootEl = document.createElement('div')
      rootEl.setAttribute('style', 'position:fixed;inset:0;z-index:300;background:rgba(15,23,42,.36);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px')
      rootEl.addEventListener('mousedown', (e) => { if (e.target === rootEl) closeModal() })
      document.body.appendChild(rootEl)
    }
    rootEl.innerHTML = `<div style="width:100%;max-width:540px;background:var(--card,#fff);color:var(--fg,#111);border:1px solid var(--line,rgba(0,0,0,.08));border-radius:16px;box-shadow:0 24px 64px rgba(15,23,42,.18);overflow:hidden" class="mp-card">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:15px 20px;border-bottom:1px solid var(--line-2,rgba(0,0,0,.06))">
        <div style="display:flex;align-items:center;gap:9px;font-weight:600;font-size:14.5px"><span class="mp-badge mp-badge-accent">订阅授权</span><span id="oauth-title">登录订阅套餐</span></div>
        <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" id="oauth-close" aria-label="关闭">✕</button>
      </div>
      <div style="padding:18px 20px;max-height:78vh;overflow:auto">${innerHtml}</div>
    </div>`
    rootEl.querySelector('#oauth-close').onclick = closeModal
    return rootEl.querySelector('div > div:last-child') || rootEl
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && rootEl) { e.stopPropagation(); closeModal() }
  })

  const PRESETS = [
    { kind: 'codex', title: 'ChatGPT Plus / Pro', desc: 'Codex 订阅 · 设备码或浏览器授权，无需 API Key', defaultId: 'chatgpt' },
    { kind: 'claude', title: 'Claude Pro / Max', desc: 'Claude Code 订阅 · 浏览器授权粘贴授权码，无需 API Key', defaultId: 'claude' },
  ]

  function renderChooser(presetKind, presetProviderId) {
    stopped = true
    stopPoll()
    let kind = presetKind === 'claude' ? 'claude' : (presetKind === 'codex' ? 'codex' : 'codex')
    let method = kind === 'codex' ? 'device' : 'browser'
    let locked = presetKind === 'codex' || presetKind === 'claude'

    function draw() {
      const p = PRESETS.find((x) => x.kind === kind)
      const methods = kind === 'codex' ? [['device', '设备码登录（推荐）', '打开官方页面输入验证码，本窗口自动完成'], ['browser', '浏览器授权码登录', '登录后复制回跳的完整 localhost URL 粘贴回来']] : [['browser', '浏览器授权码登录', '授权后页面显示 code#state，复制粘贴回来']]
      const html = `
        ${!locked ? `<div style="font-size:12px;color:var(--muted,#666);margin-bottom:8px">选择要登录的套餐：</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px">
          ${PRESETS.map((it) => `<button type="button" data-pick-kind="${it.kind}" style="text-align:left;cursor:pointer;border-radius:12px;padding:12px;border:1.5px solid ${kind === it.kind ? 'var(--accent,#10a37f)' : 'var(--line-2,rgba(0,0,0,.1))'};background:var(--bg,transparent)">
            <div style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:13.5px">${brandLogo(it.kind, 22)}<span>${esc(it.title)}</span></div>
            <div style="font-size:11.5px;color:var(--muted,#666);margin-top:6px;line-height:1.4">${esc(it.desc)}</div>
          </button>`).join('')}
        </div>` : `<div style="display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:11px;background:var(--pill,rgba(0,0,0,.04));margin-bottom:14px">${brandLogo(kind, 26)}<div><div style="font-weight:600;font-size:13.5px">${esc(p.title)}</div><div style="font-size:11.5px;color:var(--muted,#666)">${esc(p.desc)}</div></div></div>`}
        ${methods.length > 1 ? `<div style="font-size:12px;color:var(--muted,#666);margin-bottom:8px">授权方式：</div>
        <div style="display:grid;gap:8px;margin-bottom:14px">
          ${methods.map(([m, t, d]) => `<label style="display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:10px;border:1px solid ${method === m ? 'var(--accent,#10a37f)' : 'var(--line-2,rgba(0,0,0,.08))'};cursor:pointer">
            <input type="radio" name="oauth-method" value="${m}" ${method === m ? 'checked' : ''} style="margin-top:2px"/>
            <span><b style="font-size:12.5px;display:block">${esc(t)}</b><span style="font-size:11.5px;color:var(--muted,#666)">${esc(d)}</span></span>
          </label>`).join('')}
        </div>` : `<div style="margin-bottom:14px;font-size:12px;color:var(--muted,#666)">${methods[0][2]}</div>`}
        <label style="display:block;font-size:12px;color:var(--muted,#666);margin-bottom:5px">供应商 ID（在供应商列表中显示）</label>
        <input id="oauth-prov-id" class="mp-input" style="width:100%" value="${esc(presetProviderId || (kind === 'codex' ? 'chatgpt' : 'claude'))}" placeholder="${kind === 'codex' ? 'chatgpt' : 'claude'}"/>
        <div style="font-size:11.5px;color:var(--muted,#666);margin:6px 0 16px;line-height:1.5">提示：相同供应商 ID 下再次登录不同账号会自动组成多账号池（额度耗尽自动切换）；换用新 ID 则创建独立供应商。</div>
        <div id="oauth-err" style="color:#dc2626;font-size:12px;min-height:18px;margin-bottom:6px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="mp-btn mp-btn-sm" id="oauth-cancel">取消</button>
          <button type="button" class="mp-btn mp-btn-primary" id="oauth-begin">开始授权 →</button>
        </div>`
      shell(html)
      rootEl.querySelectorAll('[data-pick-kind]').forEach((b) => {
        b.onclick = () => { kind = b.dataset.pickKind; presetProviderId = ''; method = kind === 'codex' ? 'device' : 'browser'; draw() }
      })
      rootEl.querySelectorAll('input[name="oauth-method"]').forEach((r) => {
        r.onchange = () => { method = r.value; draw() }
      })
      rootEl.querySelector('#oauth-cancel').onclick = closeModal
      rootEl.querySelector('#oauth-begin').onclick = begin
    }

    async function begin() {
      const providerId = rootEl.querySelector('#oauth-prov-id').value.trim()
      const btn = rootEl.querySelector('#oauth-begin')
      const errEl = rootEl.querySelector('#oauth-err')
      btn.disabled = true
      btn.textContent = '正在准备授权…'
      errEl.textContent = ''
      try {
        const res = await api('/oauth/start', { method: 'POST', body: JSON.stringify({ kind, method, providerId }) })
        stopped = false
        currentLoginId = res.loginId
        if (res.method === 'device') renderDeviceWaiting(res)
        else renderBrowserWaiting(res, kind)
      } catch (e) {
        errEl.textContent = e.message || String(e)
        btn.disabled = false
        btn.textContent = '开始授权 →'
      }
    }

    draw()
  }

  function renderDeviceWaiting(res) {
    const html = `
      <div style="text-align:center;padding:4px 0 8px">
        <div style="font-size:13px;color:var(--muted,#666);margin-bottom:10px">在打开的 ChatGPT 页面中输入以下验证码</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:14px">
          <code style="font-size:26px;font-weight:700;letter-spacing:2px;padding:9px 18px;border-radius:10px;background:var(--pill,rgba(0,0,0,.05));user-select:all">${esc(res.userCode || '')}</code>
          <button type="button" class="mp-btn mp-btn-sm" id="oauth-copy-code">复制</button>
        </div>
        <div style="display:flex;justify-content:center;margin-bottom:16px"><button type="button" class="mp-btn mp-btn-primary" id="oauth-open-url">打开 ChatGPT 授权页 ↗</button></div>
        <p style="font-size:12px;color:var(--muted,#666);line-height:1.6;margin:0 0 16px">${esc(res.instructions || '')}</p>
        <div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:10px;border-radius:10px;background:var(--pill,rgba(0,0,0,.035));font-size:12.5px" id="oauth-status">
          <span class="mp-dot" style="display:inline-block"></span><span id="oauth-status-text">等待你在浏览器完成授权（本窗口自动检测）…</span>
        </div>
      </div>`
    shell(html)
    rootEl.querySelector('#oauth-copy-code').onclick = () => { navigator.clipboard?.writeText(res.userCode || ''); toast('验证码已复制') }
    rootEl.querySelector('#oauth-open-url').onclick = () => window.open(res.url, '_blank', 'noopener')
    window.open(res.url, '_blank', 'noopener')

    const tick = async () => {
      if (stopped || !currentLoginId || currentLoginId !== res.loginId) return
      try {
        const r = await api('/oauth/poll', { method: 'POST', body: JSON.stringify({ loginId: res.loginId }) })
        if (stopped) return
        if (r.status === 'done') {
          stopPoll()
          const st = rootEl?.querySelector('#oauth-status')
          if (st) st.innerHTML = `<span style="color:#16a34a;font-weight:600">✓ 登录成功：${esc(r.account || '')}${r.plan ? '（' + esc(r.plan) + '）' : ''}</span>`
          toast('ChatGPT 订阅登录成功')
          setTimeout(() => { closeModal(); onDone && onDone() }, 700)
          return
        }
        if (r.status === 'failed') {
          stopPoll()
          const stEl = rootEl?.querySelector('#oauth-status-text')
          if (stEl) stEl.textContent = r.error || '授权失败，请关闭后重新发起'
          return
        }
      } catch {}
      if (!stopped) pollTimer = setTimeout(tick, Math.max(3000, (res.intervalSec || 5) * 1000))
    }
    pollTimer = setTimeout(tick, 2500)
  }

  function renderBrowserWaiting(res, kind) {
    const html = `
      <div>
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
          <button type="button" class="mp-btn mp-btn-primary" id="oauth-open-browser">打开授权页面 ↗</button>
          <button type="button" class="mp-btn mp-btn-sm" id="oauth-copy-url">复制授权链接</button>
        </div>
        <p style="font-size:12px;color:var(--muted,#666);line-height:1.65;margin:0 0 12px">${esc(res.instructions || '')}</p>
        <label style="display:block;font-size:12px;font-weight:500;margin-bottom:6px">粘贴授权码（code#state）或完整回调 URL</label>
        <textarea id="oauth-paste-input" class="mp-input" rows="3" style="width:100%;font-family:ui-monospace,monospace;font-size:12px" placeholder="${res.kind === 'claude' || res.providerId === 'claude' ? '例如：abc123…#f8e9… 或完整链接' : '例如：http://localhost:1455/auth/callback?code=…&state=…'}"></textarea>
        <div id="oauth-paste-err" style="color:#dc2626;font-size:12px;min-height:20px;margin-top:6px"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
          <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" id="oauth-back-step">‹ 重新选择</button>
          <button type="button" class="mp-btn mp-btn-primary" id="oauth-submit-code">完成登录</button>
        </div>
      </div>`
    shell(html)
    rootEl.querySelector('#oauth-open-browser').onclick = () => window.open(res.url, '_blank', 'noopener')
    rootEl.querySelector('#oauth-copy-url').onclick = () => { navigator.clipboard?.writeText(res.url); toast('授权链接已复制') }
    rootEl.querySelector('#oauth-back-step').onclick = () => { closeModal(); openFlowModal({ kind }) }
    window.open(res.url, '_blank', 'noopener')
    rootEl.querySelector('#oauth-submit-code').onclick = async () => {
      const input = rootEl.querySelector('#oauth-paste-input').value.trim()
      const errEl = rootEl.querySelector('#oauth-paste-err')
      const btn = rootEl.querySelector('#oauth-submit-code')
      errEl.textContent = ''
      btn.disabled = true
      btn.textContent = '正在换取令牌…'
      try {
        const r = await api('/oauth/complete', { method: 'POST', body: JSON.stringify({ loginId: res.loginId, input }) })
        if (r.ok || r.status === 'done') {
          toast('订阅登录成功：' + (r.account || '') + (r.plan ? `（${r.plan}）` : ''))
          closeModal()
          onDone && onDone()
          return
        }
        errEl.textContent = r.error || '授权失败'
      } catch (e) {
        errEl.textContent = e.message || String(e)
      } finally {
        btn.disabled = false
        btn.textContent = '完成登录'
      }
    }
  }

  function openFlowModal(opts = {}) {
    renderChooser(opts.kind || '', opts.providerId || '')
  }

  // Capture-phase delegation so clicks never bubble into provider-row editor handlers
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-oauth-open]')
    if (t) {
      e.preventDefault(); e.stopPropagation()
      openFlowModal({ kind: t.dataset.oauthOpen || '', providerId: t.dataset.provider || '' })
      return
    }
    const r = e.target.closest('[data-oauth-relogin]')
    if (r) {
      e.preventDefault(); e.stopPropagation()
      openFlowModal({ kind: r.dataset.oauthRelogin, providerId: r.dataset.provider || '' })
    }
  }, true)

  function sectionHtml(q) {
    const query = String(q || '').trim().toLowerCase()
    const hit = (s) => !query || s.toLowerCase().includes(query)
    const subs = PRESETS.filter((p) => hit(p.title) || hit(p.kind) || hit(p.desc) || hit(p.defaultId) || (!query))
    const all = subs.length ? subs : (hit('chatgpt claude 订阅 授权 oauth') ? PRESETS : [])
    if (!all.length) return ''
    return `<div class="flex items-baseline gap-2 px-2 pt-4 pb-1.5 text-[12px]"><b class="text-[13px] font-semibold text-fg">订阅授权</b><span class="text-muted">用 ChatGPT / Claude 套餐登录，无需 API Key</span></div>
      <div class="grid gap-x-3 gap-y-[1px]" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">
        ${all.map((p) => `<button type="button" class="mp-tile" data-oauth-open="${p.kind}" title="${esc(p.desc)}">
          <span class="mp-tile-ic">${brandLogo(p.kind, 18)}</span>
          <span class="min-w-0 flex-1 truncate text-[13px]">${esc(p.title)}</span>
        </button>`).join('')}
      </div>`
  }

  return { openFlowModal, sectionHtml }
}
