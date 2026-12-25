if (typeof globalThis.structuredClone !== 'function') { globalThis.structuredClone = (v) => JSON.parse(JSON.stringify(v)); }
/* petrel provider editor view — Hono/JSX shell + Tailwind classes, aligned with magpie's provider editor */
window.createProviderEditor = function createProviderEditor(ctx) {
  const { api, toast, esc, openModal, confirmBox, copyText, providerTile } = ctx

  const CATS = ['全部', '推理', '多模态', '代码', '免费', '图像', '视频', '语音', '嵌入']

  // Model kinds (media / retrieval models) — mirrors server catalog MODEL_KINDS / magpie kindAct
  const KINDS = [
    { value: '', label: '对话模型（自动）', en: 'Chat', tag: '', endpoint: '' },
    { value: 'image', label: '图像模型', en: 'Image model', tag: 'image', endpoint: '/v1/images/generations' },
    { value: 'video', label: '视频模型', en: 'Video model', tag: 'video', endpoint: '/v1/videos' },
    { value: 'speech', label: '语音合成', en: 'Speech model', tag: 'speech', endpoint: '/v1/audio/speech' },
    { value: 'transcription', label: '语音转文字', en: 'Transcription model', tag: 'transcription', endpoint: '/v1/audio/transcriptions' },
    { value: 'embedding', label: '嵌入模型', en: 'Embedding model', tag: 'embedding', endpoint: '/v1/embeddings' },
    { value: 'rerank', label: '重排模型', en: 'Rerank model', tag: 'rerank', endpoint: '/v1/rerank' },
  ]
  const KIND_VALUES = KINDS.map((k) => k.value)
  const kindMetaOf = (kind) => KINDS.find((k) => k.value === (kind || '')) || KINDS[0]

  function inferKindClient(m) {
    const raw = String(m.id || '').toLowerCase()
    const i = raw.lastIndexOf('/')
    const id = i >= 0 ? raw.slice(i + 1) : raw
    if (id.startsWith('gpt-live-') || id.startsWith('gpt-realtime-')) return ''
    if (id.includes('rerank')) return 'rerank'
    if (id.includes('embed') || id.startsWith('bge-') || id.startsWith('voyage-')) return 'embedding'
    if (id.includes('whisper') || id.includes('transcribe') || (id.startsWith('mimo-') && (id.endsWith('-asr') || id.includes('-asr-')))) return 'transcription'
    if (id.startsWith('tts-') || id.includes('-tts')) return 'speech'
    if (id.includes('sora') || id.includes('seedance') || (/\b(video|t2v|i2v)\b/.test(id) && !/cogvideox/.test(id))) return 'video'
    const outs = m.modalities && m.modalities.output
    if (Array.isArray(outs) && outs.includes('image') && !outs.includes('text') && !id.includes('deep-research')) return 'image'
    if (!(id.includes('deep-research') || id.endsWith('/auto'))) {
      for (const w of ['gpt-image', 'chatgpt-image', 'dall-e', 'imagen', 'imagine', 'muse-image', 'qwen-image', 'wanx', 'wan2', 'seedream', 'cogview', 'flux', 'stable-diffusion', 'sdxl', 'kolors', 'hidream', 'sensenova-u1', 'hy-image', 'h3-image', 'z-image']) {
        if (id.includes(w)) return 'image'
      }
    }
    return ''
  }
  function kindOfModel(m) {
    const explicit = typeof m.kind === 'string' ? m.kind.trim().toLowerCase() : ''
    if (explicit && KIND_VALUES.includes(explicit)) return explicit
    return inferKindClient(m)
  }
  function servesKindClient(m, kind) {
    if (kindOfModel(m) === kind) return true
    if (kind === 'image') {
      const outs = m.modalities && m.modalities.output
      if (Array.isArray(outs) && outs.includes('image')) return true
    }
    return false
  }
  function isFreeModelClient(m) {
    if (Number(m.rate || 0) > 0) return false
    if (m.free || m.zero) return true
    const c = m.cost
    if (c && c.input === 0 && c.output === 0) return true
    return /(^|[-_/:])free($|[-_])/i.test(String(m.id || ''))
  }
  function rateTagHtml(m) {
    const r = Number(m.rate || 0), w = Number(m.rateWas || 0)
    if (!(r > 0) && !(w > r)) return ''
    const times = (n) => (n < 0.001 ? '<0.001' : String(+n.toFixed(3))) + '×'
    const label = r > 0 ? times(r) : ''
    const was = w > r ? times(w) : ''
    const title = r > 0
      ? (was ? `每次请求消耗 ${label} 积分额度（优惠前 ${was}）` : `每次请求消耗 ${label} 积分额度`)
      : `当前免费（优惠前 ${was}）`
    return `<span class="mp-chip-rate" title="${esc(title)}">${was ? `<s>${esc(was)}</s>` : ''}${label ? `<span>${esc(label)}</span>` : ''}</span>`
  }
  function kindTagHtml(m) {
    const k = kindOfModel(m)
    if (k) {
      const meta = kindMetaOf(k)
      return `<span class="mp-chip-kind kind-${esc(k)}" title="模型类型：${esc(meta.label)}（右键可修改 · ${esc(meta.endpoint)}）">${esc(meta.tag)}</span>`
    }
    const outs = m.modalities && m.modalities.output
    if (Array.isArray(outs) && outs.includes('image')) {
      return `<span class="mp-chip-kind kind-image" title="可输出图像（同时支持对话与图像端点 /v1/images/generations）">image</span>`
    }
    return ''
  }

  function parseContextSize(v) {
    const s = String(v || '').trim().toLowerCase()
    if (!s) return undefined
    const m = s.match(/^(\d+(?:\.\d+)?)\s*([mk])?$/)
    if (!m) return undefined
    const n = Number(m[1])
    return Math.round(n * (m[2] === 'm' ? 1000000 : m[2] === 'k' ? 1000 : 1))
  }

  function contextLabelOf(n) {
    if (!n || n <= 0) return ''
    if (n >= 1000000) return (Number((n / 1000000).toFixed(1))) + 'M'
    if (n >= 1000) return Math.round(n / 1000) + 'K'
    return String(n)
  }

  function relTime(ts) {
    if (!ts) return '供应商列表 · 尚未获取'
    const diff = Math.max(0, Date.now() - ts)
    if (diff < 60000) return '供应商列表 · 刚刚'
    if (diff < 3600000) return `供应商列表 · ${Math.floor(diff / 60000)}分钟前`
    if (diff < 86400000) return `供应商列表 · ${Math.floor(diff / 3600000)}小时前`
    return `供应商列表 · ${new Date(ts).toLocaleDateString()}`
  }

  function matchPattern(pat, id) {
    const p = pat.trim()
    if (!p) return false
    if (p.startsWith('re:')) { try { return new RegExp(p.slice(3), 'i').test(id) } catch { return false } }
    if (p.includes('*')) return new RegExp('^' + p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i').test(id)
    return id.toLowerCase().includes(p.toLowerCase())
  }

  async function render(providerId, options = {}) {
    ctx = { ...ctx, ...(options || {}) }
    const mode = options.mode || 'modal'
    const container = options.container || document.getElementById('view')
    let p, keys = [], pendingKeys = [], presetInfo = null, isNew = false

    if (providerId === null || providerId === undefined) {
      isNew = true
      const pr = options.preset || null
      presetInfo = pr
      const d = options.draft || {}
      p = {
        id: d.id || pr?.id || '',
        name: d.name || pr?.fullName || pr?.name || '自定义供应商',
        kind: d.kind || pr?.kind || 'chat',
        base_url: d.baseUrl !== undefined ? d.baseUrl : (pr?.baseUrl || ''),
        npm: pr?.npm || '@ai-sdk/openai-compatible',
        models: d.model ? [{ id: d.model, name: d.model, disabled: false }] : structuredClone(pr?.models || []),
        enabled: true,
        headers: {},
        options: {
          fetchModels: pr ? !pr.noList : true,
          ...(pr?.only ? { only: pr.only } : {}),
          ...(pr?.endpoints ? { endpoints: pr.endpoints } : {}),
          ...(pr?.anthropicUrl ? { anthropicUrl: pr.anthropicUrl } : {}),
          ...(pr ? { presetId: pr.id } : {}),
        },
      }
      if (pr?.noKey) pendingKeys.push({ key: 'local', label: '本地服务（免密钥）' })
      if (d.apiKey) pendingKeys.push({ key: d.apiKey, label: '' })
      if (d.regionId && pr?.regions) {
        const reg = pr.regions.find((r) => r.id === d.regionId)
        if (reg) applyRegionToDraft(p, reg)
      }
    } else {
      const all = await api('/providers')
      const found = all.find((x) => x.id === providerId)
      if (!found) throw new Error(`供应商 ${providerId} 不存在`)
      p = found
      keys = await api('/providers/' + encodeURIComponent(providerId) + '/keys')
    }

    const ed = {
      p: structuredClone(p),
      original: structuredClone(p),
      keys,
      pendingKeys,
      isNew,
      mode,
      presetInfo,
      advOpen: isNew && !presetInfo,
      filterTab: 'all',
      showRest: false,
      catFilter: '全部',
      famFilter: '',
      kindFilter: '',
      searchQuery: '',
      planMode: p.options?.planMode || 'payg',
      dirty: isNew,
      selKeyId: (keys.find((k) => k.enabled) || keys[0])?.id || '',
    }
    if (!ed.p.options) ed.p.options = {}

    function applyRegionToDraft(draftP, reg) {
      draftP.base_url = reg.baseUrl
      draftP.kind = reg.kind
      draftP.npm = reg.npm
      const have = new Set(draftP.models.map((m) => m.id))
      for (const rm of reg.models || []) if (!have.has(rm.id)) draftP.models.push(structuredClone(rm))
      draftP.options.endpoints = reg.endpoints || draftP.options.endpoints || {}
      draftP.options.anthropicUrl = reg.anthropicUrl || draftP.options.anthropicUrl
      draftP.options.regionId = reg.id
      draftP.options.planMode = /coding|plan/i.test(reg.id + ' ' + reg.name) ? 'coding' : 'payg'
    }

    const usageCounts = {}
    if (true) {
      try {
        const u = await api('/usage?limit=300')
        for (const r of u.recent || []) {
          const mdl = String(r.requested_model || '')
          const shortId = mdl.includes('/') ? mdl.slice(mdl.indexOf('/') + 1) : mdl
          usageCounts[shortId] = (usageCounts[shortId] || 0) + 1
          usageCounts[mdl] = (usageCounts[mdl] || 0) + 1
        }
      } catch {}
    }

    function markDirty() { ed.dirty = true; const dot = document.getElementById('pe-dirty'); if (dot) dot.classList.remove('hidden') }

    function hostOf(url) { try { return new URL(url).host } catch { return url || '本地端点' } }
    function originOf(url) { try { return new URL(url).origin } catch { return '#' } }

    // ---- Model chip right-click menu (aligned with magpie openRowMenu / modelActs) ----
    let rowMenuState = null
    function closeRowMenu() {
      if (!rowMenuState) return
      const st = rowMenuState
      rowMenuState = null
      st.box.remove()
      document.removeEventListener('mousedown', st.outside, true)
      document.removeEventListener('keydown', st.keys, true)
      document.removeEventListener('scroll', st.scroll, true)
      window.removeEventListener('resize', st.resize)
    }
    function placeRowMenu(box, at) {
      const pad = 8
      const vw = window.innerWidth, vh = window.innerHeight
      const w = box.offsetWidth, h = box.offsetHeight
      let x = at.x, y = at.y
      if (x + w + pad > vw) x = Math.max(pad, vw - w - pad)
      if (y + h + pad > vh) {
        const above = at.y - h
        if (above >= pad) y = above
        else { y = Math.max(pad, vh - h - pad); box.style.maxHeight = Math.max(vh - pad * 2, h) + 'px' }
      }
      box.style.left = Math.max(pad, x) + 'px'
      box.style.top = Math.max(pad, y) + 'px'
    }
    function openRowMenu(anchor, acts, at) {
      const again = rowMenuState && rowMenuState.anchor === anchor
      closeRowMenu()
      if (again) return
      const box = document.createElement('div')
      box.className = 'mp-row-menu'
      box.setAttribute('role', 'menu')
      box.oncontextmenu = (e) => e.preventDefault()
      const items = []
      const icon = (d) => `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`
      for (const o of acts) {
        if (o.sep) { const sp = document.createElement('div'); sp.className = 'rm-sep'; box.append(sp) }
        const b = document.createElement('button')
        b.type = 'button'; b.className = 'rm-item'; b.setAttribute('role', 'menuitem')
        b.disabled = !!o.off
        b.innerHTML = `${o.icon ? icon(o.icon) : ''}<span class="rm-name">${esc(o.name)}</span>${o.key ? `<span class="rm-key">${esc(o.key)}</span>` : ''}`
        if (o.tip) b.title = o.tip
        if (o.why) { b.classList.add('has-why'); b.title = o.why; b.querySelector('.rm-name').insertAdjacentHTML('beforeend', `<span class="rm-why">${esc(o.why)}</span>`) }
        b.onclick = (e) => { e.stopPropagation(); closeRowMenu(); try { o.run(e) } catch (err) { toast(err && err.message ? err.message : String(err), 'error') } }
        box.append(b)
        if (!o.off) items.push(b)
      }
      document.body.append(box)
      placeRowMenu(box, at || { x: 0, y: 0 })
      const outside = (e) => { if (!box.contains(e.target) && !(anchor && anchor.contains(e.target))) closeRowMenu() }
      const scroll = (e) => { if (!box.contains(e.target)) closeRowMenu() }
      const keys = (e) => {
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closeRowMenu(); return }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          if (!items.length) return
          const i = items.indexOf(document.activeElement)
          const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
          items[next].focus()
        } else if (e.key === 'Enter' && document.activeElement && items.includes(document.activeElement)) {
          e.preventDefault(); document.activeElement.click()
        }
      }
      const resize = () => closeRowMenu()
      document.addEventListener('mousedown', outside, true)
      document.addEventListener('keydown', keys, true)
      document.addEventListener('scroll', scroll, true)
      window.addEventListener('resize', resize)
      rowMenuState = { box, anchor, outside, keys, scroll, resize }
      items[0]?.focus({ preventScroll: true })
    }

    const ICON_PLAY = 'M5.5 3.5v9L12.5 8z'
    const ICON_COPY = 'M5.5 5.5V3.5h7v7h-2M3.5 5.5h7v7h-7z'
    const ICON_GROUP = 'M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM11.5 9.5v4M9.5 11.5h4'
    const ICON_IMAGE = 'M2.5 3.5h11v9h-11zM2.5 10.5l3-3 2.5 2.5 2-2 3 3'
    const ICON_SLIDERS = 'M2.5 4.5h11M2.5 11.5h11M5.5 2.5v4M10.5 9.5v4'
    const ICON_KIND = 'M2.5 3.5h4.5v4.5h-4.5zM9 3.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM11.25 9v4.5M9 11.25h4.5'
    const ICON_CHECK = 'M3 8.5l3.2 3L13 4.5'
    const ICON_X = 'M4 4l8 8M12 4l-8 8'

    function modelImageInputOn(m) {
      const pref = m?.modelPrefs?.images ?? m?.images
      if (typeof pref === 'boolean') return pref
      const inp = m?.modalities?.input
      if (Array.isArray(inp)) return inp.includes('image')
      return /vision|-vl|4o|flash|multimodal/i.test(String(m?.id || ''))
    }

    function testOneModel(m) {
      if (ed.isNew) { toast('请先保存供应商再测试模型', 'error'); return }
      if (!m) return
      const title = `测试模型 ${m.id}`
      openModal({
        title, hideOk: true, wide: false,
        body: `<div class="flex flex-col gap-2 text-[12.5px]"><div class="flex items-center justify-between rounded-[7px] bg-pill px-3 py-2"><span class="mono truncate">${esc(m.id)}</span><span id="otm-state" style="color:var(--accent)">测试中…</span></div><div id="otm-result" class="mono whitespace-pre-wrap break-all rounded-[7px] p-3 text-[12px]" style="background:var(--card-2);border:.5px solid var(--line-2);max-height:240px;overflow:auto;color:var(--muted)">等待响应…</div></div>`,
        onMount() {
          ;(async () => {
            try {
              const r = await api('/providers/' + encodeURIComponent(ed.p.id) + '/test', { method: 'POST', body: JSON.stringify({ model: m.id, maxTokens: 32 }) })
              const st = document.getElementById('otm-state'), res = document.getElementById('otm-result')
              if (!st || !res) return
              if (r.ok) {
                st.innerHTML = `<span style="color:var(--green)">✓ ${r.ms} ms</span>`
                const txt = r.response?.choices?.[0]?.message?.content ?? JSON.stringify(r.response, null, 2)
                res.textContent = String(txt)
              } else {
                st.innerHTML = `<span style="color:var(--red)">✕ HTTP ${r.status}</span>`
                res.textContent = JSON.stringify(r.response?.error || r.response, null, 2).slice(0, 2000)
              }
              toast(r.ok ? `模型 ${m.id} 测试通过（${r.ms} ms）` : `模型 ${m.id} 测试失败（HTTP ${r.status}）`, r.ok ? 'ok' : 'error')
            } catch (e) {
              const st = document.getElementById('otm-state'), res = document.getElementById('otm-result')
              if (st) st.innerHTML = `<span style="color:var(--red)">✕ 失败</span>`
              if (res) res.textContent = e.message
              toast('测试失败：' + e.message, 'error')
            }
          })()
        },
      })
    }

    async function addModelToGroup(m) {
      const full = `${ed.p.id}/${m.id}`
      let groups
      try { groups = await api('/groups') } catch (e) { toast('读取路由组失败：' + e.message, 'error'); return }
      if (!groups.length) {
        // No groups yet: ask for a name and create one containing this model
        openModal({
          title: '新建路由组并加入模型', okText: '创建',
          body: `<div class="flex flex-col gap-3"><div><label class="mb-1 block text-[12px] text-muted">路由组名称</label><input id="otg-name" class="mp-input w-full" placeholder="例如 coding" /></div><div class="text-[12px] text-muted">将自动加入模型 <span class="mono text-fg">${esc(full)}</span></div></div>`,
          async onOk(body) {
            const name = body.querySelector('#otg-name').value.trim()
            if (!name) throw new Error('请填写路由组名称')
            const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || ('group-' + Date.now())
            await api('/groups', { method: 'POST', body: JSON.stringify({ id, name, members: [full], routing: 'order' }) })
            toast(`已创建路由组「${name}」并加入 ${m.id}`)
          },
        })
        return
      }
      openModal({
        title: `将 ${m.id} 加入路由组`, okText: '保存',
        body: `<div class="flex flex-col gap-1.5" id="otg-list">${groups.map((g) => {
          const has = (g.members || g.models || []).includes(full)
          return `<label class="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px]" style="border:.5px solid var(--line-2)"><input type="checkbox" class="pe-check otg-chk" data-gid="${esc(g.id)}" ${has ? 'checked' : ''} /><span class="flex-1 truncate">${esc(g.name)}</span><span class="text-[11px] text-muted mono">${esc(g.id)}</span></label>`
        }).join('')}</div><div class="mt-2 text-[11.5px] text-muted">取消勾选会从该路由组移除该模型（保存时生效）。</div>`,
        async onOk(body) {
          const checked = new Set(Array.from(body.querySelectorAll('.otg-chk:checked')).map((x) => x.dataset.gid))
          let changed = 0
          for (const g of groups) {
            const members = [...(g.members || g.models || [])]
            const has = members.includes(full)
            const want = checked.has(g.id)
            if (want && !has) { members.push(full); changed++ }
            else if (!want && has) { members.splice(members.indexOf(full), 1); changed++ }
            else continue
            await api('/groups/' + encodeURIComponent(g.id), { method: 'PUT', body: JSON.stringify({ name: g.name, members, routing: g.routing, options: g.options, enabled: g.enabled }) })
          }
          toast(changed ? `已更新 ${changed} 个路由组的模型成员` : '路由组成员未变化')
        },
      })
    }


    function draw() {
      closeRowMenu()
      const V = container
      const p = ed.p
      const models = p.models || []
      const selected = models.filter((m) => !m.disabled)
      const famSet = [...new Set(models.map((m) => m.family || 'other'))].sort()
      const origin = originOf(p.base_url)

      const footCls = mode === 'modal'
        ? 'sticky bottom-0 z-10 mt-4 flex items-center justify-between gap-3 rounded-[12px] bg-card px-4 py-3 max-md:px-3'
        : 'fixed right-0 bottom-0 left-[212px] z-20 flex items-center justify-between gap-3 px-7 py-3 backdrop-blur-xl max-md:left-[64px] max-md:px-4'
      const advBodyCls = ed.advOpen ? 'mt-3 flex flex-col gap-3 pl-2' : 'mt-3 hidden flex-col gap-3 pl-2'
      V.innerHTML = `
        <div class="${mode === 'modal' ? 'pb-1' : 'pb-20'}">
          <div id="pe-inline-error" class="mb-3 hidden rounded-[8px] px-3 py-2 text-[12px]" style="background:var(--red-soft);color:var(--red)"></div>
          <div class="mb-4 flex items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-2.5">
              <button type="button" class="mp-btn mp-btn-ghost mp-btn-sm px-1" id="pe-back" style="color:var(--muted)">‹ 供应商</button>
              ${providerTile(p.name, p.icon || p.options?.icon)}
              <h2 class="m-0 truncate text-[15px] font-semibold text-fg">${esc(p.name)}</h2>
            </div>
            <div class="flex flex-none items-center gap-3">
              <a href="${esc(origin)}" target="_blank" rel="noopener" class="text-[12px]" style="color:var(--accent)">${esc(hostOf(p.base_url))} ↗</a>
              <button type="button" class="mp-switch" id="pe-enabled-switch" role="switch" aria-checked="${p.enabled}" title="启用 / 停用供应商" style="transform:scale(1.2);transform-origin:right center"></button>
            </div>
          </div>

          <div class="mp-card px-5 py-3">
            <div class="pe-row">
              <div class="pe-label">名称</div>
              <div class="pe-ctrl"><input id="pe-name" class="mp-input w-full" value="${esc(p.name)}" /></div>
            </div>
            <div class="pe-row">
              <div class="pe-label">ID</div>
              <div class="pe-ctrl">
                <input id="pe-id" class="mp-input mono w-full" value="${esc(p.id)}" ${ed.isNew ? "placeholder=\"my-provider\"" : "disabled"} />
                <div class="mt-1 text-[11.5px] text-muted">Agent 里按 <code>${esc(p.id)}/...</code> 选它的模型</div>
              </div>
            </div>
            <div class="pe-row">
              <div class="pe-label">账号</div>
              <div class="pe-ctrl">
                <div class="pe-box">
                  <div id="pe-key-list">${keyRowsHtml()}</div>
                  <button type="button" id="pe-toggle-addkey" class="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[12.5px] text-fg2 hover:bg-pill" style="border-top:.5px solid var(--line-2)">
                    <span class="flex h-4 w-4 items-center justify-center rounded-full border border-line text-[11px] leading-none">+</span> 添加另一个密钥
                  </button>
                  <div id="pe-addkey-inline" class="${ed.isNew ? '' : 'hidden'} px-3 py-2.5" style="border-top:.5px solid var(--line-2);background:var(--card-2)">
                    <div class="flex flex-wrap items-center gap-2">
                      <input id="pe-new-key" type="password" class="mp-input mono flex-1 min-w-[180px]" placeholder="输入新的 API Key" />
                      <input id="pe-new-key-label" class="mp-input w-[150px]" placeholder="备注（可选）" />
                      <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" id="pe-submit-key">添加</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="pe-row">
              <div class="pe-label">套餐</div>
              <div class="pe-ctrl pt-0.5">
                <div class="flex flex-wrap items-center gap-2.5">
                  <div class="seg" id="pe-plan-seg">
                    <button type="button" data-plan="payg" class="${ed.planMode === 'payg' ? 'on' : ''}">按量付费</button>
                    <button type="button" data-plan="coding" class="${ed.planMode === 'coding' ? 'on' : ''}">Coding Plan</button>
                  </div>
                  ${ed.presetInfo?.regions?.length ? `<select id="pe-region-inline" class="mp-select"><option value="">预设默认端点</option>${ed.presetInfo.regions.map((r) => `<option value="${esc(r.id)}" ${p.options.regionId === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>` : ''}
                </div>
              </div>
            </div>
            <div class="pe-row">
              <div class="pe-label">模型</div>
              <div class="pe-ctrl">
                <div class="flex flex-wrap items-center gap-2">
                  <div class="seg" id="pe-view-seg">
                    ${[['all', '供应商列表'], ['selected', '仅所选'], ['latest', '每系最新'], ['used', '仅看用量']].map(([k, l]) => `<button type="button" data-vt="${k}" class="${ed.filterTab === k ? 'on' : ''}">${l}</button>`).join('')}
                  </div>
                  <select id="pe-fam-sel" class="mp-select" title="按模型系列分类筛选">
                    <option value="">全部系列（${famSet.length}）</option>
                    ${famSet.map((f) => `<option value="${esc(f)}" ${ed.famFilter === f ? 'selected' : ''}>${esc(f)}</option>`).join('')}
                  </select>
                  <select id="pe-kind-sel" class="mp-select" title="按模型类型筛选（图像 / 语音 / 嵌入等媒体模型）">
                    <option value="" ${ed.kindFilter === '' ? 'selected' : ''}>全部类型</option>
                    <option value="__chat" ${ed.kindFilter === '__chat' ? 'selected' : ''}>对话模型</option>
                    ${KINDS.filter((k) => k.value).map((k) => `<option value="${esc(k.value)}" ${ed.kindFilter === k.value ? 'selected' : ''}>${esc(k.label)}（${esc(k.tag)}）</option>`).join('')}
                  </select>
                </div>

                <div class="mt-2 flex flex-wrap items-center gap-1.5">
                  <span class="mr-1 text-[11.5px] text-muted">分类：</span>
                  ${CATS.map((c) => `<button type="button" class="mp-badge ${ed.catFilter === c ? 'mp-badge-accent' : ''}" data-cat-f="${c}" style="height:22px;cursor:pointer">${c}</button>`).join('')}
                </div>

                <div class="mt-2.5 flex flex-wrap items-center gap-2">
                  <input id="pe-model-q" type="search" class="mp-input h-[28px] min-w-[160px] max-w-[300px] flex-1 px-2.5 py-0 text-[12px]" placeholder="筛选模型（名称 / ID、*通配* 或 re:正则）" value="${esc(ed.searchQuery)}" />
                  <button type="button" class="mp-btn mp-btn-sm" id="pe-select-all">全选</button>
                  <button type="button" class="mp-btn mp-btn-sm" id="pe-select-none">全不选</button>
                  <button type="button" class="mp-btn mp-btn-sm" id="pe-only-filter" title="只勾选当前搜索/分类筛选出的模型，其余全部取消勾选">仅选筛选结果</button>
                  <span class="ml-1 text-[11.5px] text-muted" id="pe-model-count">已选 ${selected.length} / 共 ${models.length} 个模型</span>
                </div>
                <div id="pe-filter-hint" class="mt-1 text-[11px] text-muted"></div>

                <div id="pe-chips-box" class="mt-2.5 flex flex-wrap items-center gap-2"></div>
                <div id="pe-media-endpoints" class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted"></div>

                <div class="mt-3 flex items-center gap-2">
                  <input id="pe-pattern" class="mp-input mono flex-1" placeholder="例如 *glm* 或 re:..." />
                  <button type="button" class="mp-btn mp-btn-ghost" id="pe-btn-pattern">添加模式</button>
                </div>
                <div id="pe-patterns" class="mt-1.5 flex flex-wrap gap-1.5">${patternChipsHtml()}</div>

                <div class="mt-2.5 flex flex-wrap items-center gap-2">
                  <input id="pe-add-id" class="mp-input mono w-[210px]" placeholder="添加模型 ID..." />
                  <button type="button" class="mp-btn" id="pe-btn-add-id">添加模型</button>
                  <button type="button" class="mp-btn" id="pe-btn-fetch">重新获取模型</button>
                  <button type="button" class="mp-btn" id="pe-btn-test-models">测试模型</button>
                  <button type="button" class="mp-btn" id="pe-btn-model-settings">模型设置</button>
                  <span class="text-[11.5px] text-muted" id="pe-fetched-at">${relTime(p.options.fetchedAt)}</span>
                  <button type="button" class="mp-btn mp-btn-ghost mp-btn-sm" id="pe-btn-clear-models">清除</button>
                </div>

                <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] text-fg2">
                  <label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="pe-check" id="pe-only-groups" ${p.options.onlyGroups ? 'checked' : ''} />只通过路由分组使用</label>
                  <label class="flex cursor-pointer items-center gap-2"><input type="checkbox" class="pe-check" id="pe-fetch-auto" ${p.options.fetchModels !== false ? 'checked' : ''} />拉取模型列表</label>
                </div>
                <p class="mt-1.5 mb-0 text-[11.5px] text-muted">Agent 看到的是已勾选的模型。${p.options.onlyGroups ? '（当前仅在路由组中可用，不单独出现在 /v1/models）' : ''}</p>
              </div>
            </div>
            <div class="pe-row">
              <div class="pe-label">端点</div>
              <div class="pe-ctrl">
                <div class="flex flex-col gap-1.5 text-[12px]">
${endpointRowsHtml()}
                </div>
                <div class="mt-2.5 flex items-center gap-2">
                  <button type="button" class="mp-btn" id="pe-btn-test-endpoint">测试</button>
                  <span id="pe-endpoint-result" class="text-[12px] text-muted"></span>
                </div>
              </div>
            </div>

            <div class="mt-2 pt-3" style="border-top:.5px solid var(--line-2)">
              <button type="button" id="pe-adv-toggle" class="flex items-center gap-1.5 text-[12.5px] text-fg2">高级 <span id="pe-adv-arrow">${ed.advOpen ? '⌃' : '⌄'}</span></button>
              <div id="pe-adv-body" class="${advBodyCls}">
                <div class="grid grid-cols-2 gap-3 max-md:grid-cols-1">
                  <div><label class="mb-1 block text-[12px] text-muted">Base URL</label><input id="pe-base" class="mp-input mono w-full" value="${esc(p.base_url)}" /></div>
                  <div><label class="mb-1 block text-[12px] text-muted">API 包类型 npm</label><input id="pe-npm" class="mp-input mono w-full" value="${esc(p.npm || '')}" placeholder="@ai-sdk/openai-compatible" /></div>
                </div>
                <div><label class="mb-1 block text-[12px] text-muted">上下文窗口批量设置（如 1m、200k，应用到所有已选模型）</label><div class="flex items-center gap-2"><input id="pe-ctx-batch" class="mp-input mono w-[180px]" placeholder="1m" /><button type="button" class="mp-btn mp-btn-sm" id="pe-ctx-apply">应用到已选</button></div></div>
                <div><label class="mb-1 block text-[12px] text-muted">自定义请求头 JSON</label><textarea id="pe-headers" rows="2" class="mp-textarea mono w-full">${esc(JSON.stringify(p.headers || {}))}</textarea></div>
              </div>
            </div>
          </div>
        </div>

        <div class="${footCls}" style="${mode === 'modal' ? 'background:var(--card);border:.5px solid var(--line)' : 'background:var(--bar-bg);border-top:.5px solid var(--line)'}">
          <div class="flex items-center gap-4">
            ${ed.isNew ? '' : `<button type="button" class="text-[12.5px]" style="color:var(--red)" id="pe-btn-remove">移除</button>
            <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" id="pe-btn-duplicate">再添加一个 ${esc(p.name)}</button>
            <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" id="pe-btn-copy">复制</button>`}
          </div>
          <div class="flex items-center gap-2">
            <span id="pe-dirty" class="mr-2 ${ed.dirty ? '' : 'hidden'} text-[11.5px]" style="color:var(--amber)">● 有未保存更改</span>
            <button type="button" class="mp-btn" id="pe-btn-close">关闭</button>
            <button type="button" class="mp-btn mp-btn-primary px-4" id="pe-btn-save">保存</button>
          </div>
        </div>`
      drawChips()
      bindEvents()
    }


    function endpointRowsHtml() {
      const labels = { chat: 'OpenAI', responses: 'Responses', anthropic: 'Anthropic', gemini: 'Gemini' }
      const primaryLabel = labels[ed.p.kind] || 'OpenAI'
      const seen = new Set()
      const rows = []
      const push = (label, url, dim) => {
        const u = String(url || '')
        if (!u || seen.has(u)) return
        seen.add(u)
        rows.push(`<div class="flex items-center gap-3"><span class="w-[68px] flex-none text-muted">${esc(label)}</span><code class="mono ${dim ? 'text-muted' : 'text-fg2'} break-all">${esc(u)}</code></div>`)
      }
      push(primaryLabel, ed.p.base_url, false)
      const eps = ed.p.options.endpoints || {}
      for (const [k, label] of Object.entries(labels)) if (eps[k] && eps[k] !== ed.p.base_url) push(label, eps[k], true)
      return rows.join('')
    }

    function keyRowsHtml() {
      if (ed.isNew) {
        const rows = ed.pendingKeys.map((k, i) => {
          const masked = k.label === '本地服务（免密钥）' ? '本地服务免密钥' : (k.key.length > 9 ? esc(k.key.slice(0, 4)) + '…' + esc(k.key.slice(-3)) : '••••••')
          return `<div class="flex items-center gap-2.5 px-3 py-2.5 text-[12.5px]" style="border-bottom:.5px solid var(--line-2)"><span class="flex h-4 w-4 items-center justify-center rounded-full border" style="border-color:var(--accent)"><span class="h-2 w-2 rounded-full" style="background:var(--accent)"></span></span><span class="mono text-fg">${masked}</span>${k.label && k.label !== '本地服务（免密钥）' ? `<span class="text-[11.5px] text-muted">${esc(k.label)}</span>` : ''}<span class="mp-badge mp-badge-amber">待保存</span><div class="ml-auto"><button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" data-del-pending="${i}">移除</button></div></div>`
        }).join('')
        return rows || ''
      }
      if (!ed.keys.length) return '<div class="px-3 py-3 text-[12px] text-muted">暂无账号密钥，点击下方「添加另一个密钥」添加。</div>'
      return ed.keys.map((k) => `
        <div class="flex flex-wrap items-center gap-2.5 px-3 py-2.5 text-[12.5px]" style="border-bottom:.5px solid var(--line-2)">
          <button type="button" class="flex h-4 w-4 flex-none items-center justify-center rounded-full border" style="border-color:${ed.selKeyId === k.id ? 'var(--accent)' : 'var(--line)'}" data-sel-key="${k.id}" title="用作拉取模型的默认密钥">
            ${ed.selKeyId === k.id ? '<span class="h-2 w-2 rounded-full" style="background:var(--accent)"></span>' : ''}
          </button>
          <span class="mono text-fg">${esc(k.secret)}</span>
          ${k.label && k.label !== `${ed.p.id} key` ? `<span class="text-[11.5px] text-muted">${esc(k.label)}</span>` : ''}
          <button type="button" class="mp-badge" data-rename-key="${k.id}" data-label="${esc(k.label)}" style="cursor:pointer">加备注</button>
          <span class="mp-badge">任意协议</span>
          <span class="text-[11.5px] text-muted">优先级 ${k.priority} · 权重 ${k.weight}</span>
          <div class="ml-auto flex items-center gap-2">
            <span class="mp-badge ${k.enabled ? 'mp-badge-green' : ''}">${k.enabled ? '使用中' : '已停用'}</span>
            <button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" data-del-key="${k.id}">删</button>
          </div>
        </div>`).join('')
    }

    function patternChipsHtml() {
      const pats = ed.p.options.modelPatterns || []
      return pats.map((p, i) => `<span class="mp-badge mono font-normal" style="background:var(--accent-soft);color:var(--accent)">模式 ${esc(p)} <button type="button" data-rm-pat="${i}" style="margin-left:4px">✕</button></span>`).join('')
    }

    function matchesSearch(m) {
      const raw = String(ed.searchQuery || '').trim()
      if (!raw) return true
      const id = String(m.id || '').toLowerCase()
      const nm = String(m.name || '').toLowerCase()
      if (raw.startsWith('re:')) {
        try { return new RegExp(raw.slice(3), 'i').test(m.id) || new RegExp(raw.slice(3), 'i').test(m.name || '') } catch { return false }
      }
      if (raw.includes('*')) {
        try {
          const re = new RegExp('^' + raw.toLowerCase().split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
          return re.test(id) || re.test(nm)
        } catch { return false }
      }
      const q = raw.toLowerCase()
      return id.includes(q) || nm.includes(q)
    }

    function updateCountLabel() {
      const cnt = document.getElementById('pe-model-count')
      if (!cnt) return
      const sel = ed.p.models.filter((x) => !x.disabled).length
      const hasQ = Boolean(String(ed.searchQuery || '').trim())
      const visCount = hasQ ? computeVisible().length : 0
      cnt.textContent = `已选 ${sel} / 共 ${ed.p.models.length} 个模型` + (hasQ ? `（筛选匹配 ${visCount} 个）` : '')
    }

    function computeVisible() {
      const all = ed.p.models || []
      const hasSearch = Boolean(String(ed.searchQuery || '').trim())
      let base = hasSearch ? [...all] : all
      if (ed.filterTab === 'selected' && !hasSearch) base = all.filter((m) => !m.disabled)
      else if (ed.filterTab === 'latest') {
        const byFam = new Map()
        for (const m of all) {
          const f = m.family || 'other'
          if (!byFam.has(f)) byFam.set(f, [])
          byFam.get(f).push(m)
        }
        base = [...byFam.values()].map((arr) => [...arr].sort((a, b) => String(b.id).localeCompare(String(a.id), undefined, { numeric: true }))[0]).filter(Boolean)
      } else if (ed.filterTab === 'used') {
        base = all.filter((m) => (usageCounts[m.id] || 0) > 0).sort((a, b) => (usageCounts[b.id] || 0) - (usageCounts[a.id] || 0))
      }
      if (ed.catFilter !== '全部') {
        const c = ed.catFilter
        const kindForCat = { '图像': 'image', '视频': 'video', '语音': ['speech', 'transcription'], '嵌入': 'embedding', '重排': 'rerank' }[c]
        base = base.filter((m) => {
          if (c === '免费') return isFreeModelClient(m) || (m.categories || []).includes('免费')
          const k = kindOfModel(m)
          if (kindForCat) {
            const ok = Array.isArray(kindForCat)
              ? kindForCat.some((kk) => servesKindClient(m, kk))
              : servesKindClient(m, kindForCat)
            if (ok) return true
          }
          return (m.categories || []).includes(c)
        })
      }
      if (ed.famFilter) base = base.filter((m) => (m.family || 'other') === ed.famFilter)
      if (ed.kindFilter) base = base.filter((m) => ed.kindFilter === '__chat' ? kindOfModel(m) === '' : servesKindClient(m, ed.kindFilter))
      base = base.filter(matchesSearch)
      return base
    }

    function drawChips() {
      const box = document.getElementById('pe-chips-box')
      if (!box) return
      const all = ed.p.models || []
      const hasSearch = Boolean(String(ed.searchQuery || '').trim())
      const shownBase = computeVisible()
      // Track original indices in ed.p.models for toggling
      const chipHtml = (m) => {
        const idx = ed.p.models.indexOf(m)
        const on = !m.disabled
        const tag = ed.filterTab === 'used' && usageCounts[m.id] ? `${usageCounts[m.id]}次` : contextLabelOf(m.limit?.context)
        const kmeta = kindMetaOf(kindOfModel(m))
        const kindNote = kmeta.value ? ` · 类型: ${kmeta.label}` : ''
        const rateNote = Number(m.rate || 0) > 0 ? ` · 倍率: ${m.rate}×` : (Number(m.rateWas || 0) > 0 ? ` · 倍率: 优惠前 ${m.rateWas}×` : '')
        const title = `系列: ${m.family || 'other'} · 分类: ${(m.categories || []).join('/') || '文本'}${kindNote}${rateNote}（点击${on ? '取消勾选' : '勾选'} · 右键：测试 / 类型 / 路由组 / 设置）`
        return `<button type="button" class="mp-model-chip ${on ? 'on' : ''}" data-vi="${idx}" title="${esc(title)}">${on ? '✓ ' : ''}${window.brandIconHtml ? window.brandIconHtml(m.id, 14) : ""}<span>${esc(m.name || m.id)}</span>${isFreeModelClient(m) && kindOfModel(m) === '' ? '<span class="mp-chip-free" title="套餐免费模型">free</span>' : ''}${kindTagHtml(m)}${rateTagHtml(m)}${tag ? `<span class="mp-chip-tag">${esc(tag)}</span>` : ''}</button>`
      }

      let html = ''
      if (ed.filterTab === 'selected' && !ed.showRest && !hasSearch) {
        // Show selected models matching filters, plus optional "显示其余 N 个" button
        const selShown = shownBase
        const restCount = all.filter((m) => m.disabled).filter((m) => (!ed.famFilter || (m.family || 'other') === ed.famFilter) && (ed.catFilter === '全部' || (ed.catFilter === '免费' ? m.free : (m.categories || []).includes(ed.catFilter)))).length
        html = selShown.map(chipHtml).join('') || ''
        if (restCount > 0) html += `<button type="button" class="mp-btn mp-btn-sm mp-btn-ghost rounded-full" id="pe-show-rest">显示其余 ${restCount} 个</button>`
        if (!html) html = '<span class="text-[12px] text-muted">尚未勾选模型。切换到「供应商列表」勾选，或点击「重新获取模型」。</span>'
      } else {
        html = shownBase.map(chipHtml).join('') || `<span class="text-[12px] text-muted">${hasSearch ? '没有匹配搜索词的模型。' : '当前分类/筛选条件下没有模型。'}</span>`
        if (ed.filterTab === 'selected' && ed.showRest) html += `<button type="button" class="mp-btn mp-btn-sm mp-btn-ghost rounded-full" id="pe-show-rest">收起</button>`
      }
      box.innerHTML = html
      const hint = document.getElementById('pe-filter-hint')
      if (hint) {
        const vis = computeVisible().length
        const hasScope = hasSearch || ed.catFilter !== '全部' || Boolean(ed.famFilter)
        hint.textContent = hasScope
          ? `当前筛选范围：${vis} 个模型（「全选 / 全不选」只影响这 ${vis} 个；「仅选筛选结果」只保留这 ${vis} 个，其余取消）`
          : `未设筛选：当前共 ${all.length} 个模型，点 chip 直接切换勾选状态`
      }

      box.querySelectorAll('[data-vi]').forEach((btn) => {
        const m = ed.p.models[Number(btn.dataset.vi)]
        if (!m) return
        btn.onclick = () => {
          m.disabled = !m.disabled
          markDirty()
          drawChips()
          updateCountLabel()
        }
        btn.oncontextmenu = (e) => {
          e.preventDefault()
          const idx = Number(btn.dataset.vi)
          const model = ed.p.models[idx]
          if (!model) return
          const imgOn = modelImageInputOn(model)
          const acts = [
            { name: '测试此模型', icon: ICON_PLAY, tip: '向该模型发送一条最小请求以确认可用', run: () => testOneModel(model) },
            { name: '复制模型 ID', icon: ICON_COPY, tip: model.id, run: () => { copyText(model.id); toast(`已复制模型 ID：${model.id}`) } },
            { name: '复制完整 ID', icon: ICON_COPY, tip: `${ed.p.id}/${model.id}`, run: () => { const full = `${ed.p.id}/${model.id}`; copyText(full); toast(`已复制完整 ID：${full}`) } },
            { name: '加入路由组…', icon: ICON_GROUP, sep: true, tip: '把该模型加入或移出路由组', run: () => { addModelToGroup(model).catch((err) => toast(err.message || String(err), 'error')) } },
            { name: imgOn ? '关闭图片输入' : '开启图片输入', icon: ICON_IMAGE, tip: '标记该模型是否接受图片输入（用于模型分类与多模态路由提示）', run: () => {
              const next = !imgOn
              const cur = Array.isArray(model.modalities?.input) ? [...model.modalities.input] : []
              const rest = cur.filter((x) => x !== 'image')
              model.modalities = { ...(model.modalities || {}), input: next ? [...rest, 'image'] : (rest.length ? rest : ['text']) }
              model.images = next
              markDirty(); drawChips()
              toast(next ? `${model.id} 已标记为支持图片输入` : `${model.id} 已关闭图片输入`, 'info')
            } },
            { name: `类型：${kindMetaOf(kindOfModel(model)).label}…`, icon: ICON_KIND, tip: '标记模型类型：图像 / 视频 / 语音 / 转写 / 嵌入 / 重排（对齐 magpie Makes…）', run: () => openKindPicker(model, idx) },
            { name: '模型设置…', icon: ICON_SLIDERS, tip: '上下文窗口、推理、价格、积分倍率与标签', run: () => openModelSettings(idx) },
            { name: model.disabled ? '勾选此模型' : '取消勾选此模型', icon: model.disabled ? ICON_CHECK : ICON_X, sep: true, run: () => { model.disabled = !model.disabled; markDirty(); drawChips(); updateCountLabel() } },
          ]
          openRowMenu(btn, acts, { x: e.clientX, y: e.clientY })
        }
      })
      const restBtn = document.getElementById('pe-show-rest')
      if (restBtn) restBtn.onclick = () => { ed.showRest = !ed.showRest; drawChips() }
      renderMediaEndpointSummary()
    }

    function renderMediaEndpointSummary() {
      const box = document.getElementById('pe-media-endpoints')
      if (!box) return
      const enabled = (ed.p.models || []).filter((m) => !m.disabled)
      const parts = KINDS.filter((k) => k.value).map((k) => {
        const list = enabled.filter((m) => servesKindClient(m, k.value)).map((m) => m.id)
        const shown = list.slice(0, 3).join('、') + (list.length > 3 ? ` 等 ${list.length} 个` : '')
        return list.length
          ? `<span title="${esc(k.label)}端点为 ${esc(k.endpoint)}"><b class="font-medium text-fg2">${esc(k.label)}</b>：<span class="mono">${esc(shown)}</span></span>`
          : `<span style="opacity:.55">${esc(k.label)}：未选择</span>`
      })
      box.innerHTML = `<span class="font-medium text-fg2">媒体端点</span>${parts.join('<span style="opacity:.35">·</span>')}`
      box.title = '在模型右键菜单「类型」或「模型设置」中标记模型类型，标记并勾选后即可通过对应 /v1 端点直接调用（无需 provider/model 前缀）'
    }

    function openKindPicker(m, idx) {
      const explicit = KIND_VALUES.includes(String(m.kind || '').trim().toLowerCase()) ? String(m.kind).trim().toLowerCase() : ''
      const inferred = inferKindClient(m)
      const cur = explicit || inferred
      openModal({
        title: `模型类型 — ${m.id}`, hideOk: true,
        body: `<div class="flex flex-col gap-1.5">${KINDS.map((k) => {
          const on = cur === k.value
          const auto = !explicit && on && k.value !== ''
          return `<button type="button" class="flex w-full items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left text-[12.5px] hover:bg-pill kind-pick" data-kind-value="${esc(k.value)}" style="border:.5px solid ${on ? 'var(--accent)' : 'var(--line-2)'};${on ? 'background:var(--accent-soft)' : ''}">
            <span><b class="font-medium">${esc(k.label)}</b> <span class="text-muted">${esc(k.en)}</span>${k.endpoint ? `<span class="mono ml-1.5 text-[11px] text-muted">${esc(k.endpoint)}</span>` : ''}${auto ? '<span class="ml-1.5 text-[10.5px] text-muted">（自动识别）</span>' : ''}</span>
            ${on ? '<span style="color:var(--accent)">✓</span>' : ''}
          </button>`
        }).join('')}</div><div class="mt-3 text-[11.5px] text-muted">对齐 magpie「Makes: …」：选择「对话模型（自动）」表示不显式标记，按模型 ID/模态自动推断。标记为媒体类型后，该模型会显示类型标签，并在对应端点（如 /v1/embeddings、/v1/images/generations、/v1/audio/transcriptions）上被选中；不要忘记点击底部「保存」。</div>`,
        onMount(body) {
          body.querySelectorAll('.kind-pick').forEach((b) => {
            b.onclick = () => {
              const v = b.dataset.kindValue || ''
              if (v) m.kind = v
              else delete m.kind
              markDirty()
              drawChips()
              closeModal()
              toast(v ? `已将 ${m.id} 标记为「${kindMetaOf(v).label}」` : `已恢复 ${m.id} 为自动类型`)
            }
          })
        },
      })
    }

    function showInlineErr(msg) {
      const b = document.getElementById('pe-inline-error')
      if (b) { b.textContent = msg; b.classList.remove('hidden') }
      else toast(msg, 'error')
    }

    async function saveProvider(silent = true, closeAfter = false) {
      const p = ed.p
      const hText = document.getElementById('pe-headers')?.value
      let headers = p.headers || {}
      if (hText !== undefined) {
        try { headers = JSON.parse(hText || '{}') } catch { throw new Error('自定义请求头不是合法 JSON') }
      }
      const baseVal = document.getElementById('pe-base')?.value.trim() || p.base_url
      const options = { ...p.options, planMode: ed.planMode, onlyGroups: Boolean(document.getElementById('pe-only-groups')?.checked), fetchModels: Boolean(document.getElementById('pe-fetch-auto')?.checked) }

      if (ed.isNew) {
        const targetId = (document.getElementById('pe-id')?.value || '').trim()
        const nameVal = (document.getElementById('pe-name')?.value || '').trim() || p.name
        if (!targetId) throw new Error('请填写供应商 ID（在 ID 一栏输入英文标识）')
        if (!baseVal) throw new Error('请填写 Base URL（可在高级设置中修改）')
        // Include any key typed into the inline input but not yet clicked "+ 添加"
        const typedKey = document.getElementById('pe-new-key')?.value.trim()
        const typedLabel = document.getElementById('pe-new-key-label')?.value.trim() || ''
        const toSave = ed.pendingKeys.slice()
        if (typedKey && !toSave.some((k) => k.key === typedKey)) toSave.push({ key: typedKey, label: typedLabel })
        const existing = await api('/providers')
        if (existing.some((x) => x.id === targetId)) throw new Error(`供应商 ID "${targetId}" 已存在，请换一个新的 ID（或返回列表点击已有供应商编辑）`)

        const r = await api('/providers', { method: 'POST', body: JSON.stringify({ id: targetId, name: nameVal, kind: p.kind, baseUrl: baseVal, npm: document.getElementById('pe-npm')?.value.trim() || p.npm, models: p.models, headers, options, apiKey: toSave[0]?.key || undefined }) })
        for (const extra of toSave.slice(1)) {
          if (extra.key === 'local' && r.options?.noKey) continue
          await api('/providers/' + encodeURIComponent(r.id) + '/keys', { method: 'POST', body: JSON.stringify({ key: extra.key, label: extra.label || undefined }) })
        }
        ed.isNew = false
        ed.p = structuredClone(r)
        ed.p.options = { ...ed.p.options, ...options }
        ed.keys = await api('/providers/' + encodeURIComponent(r.id) + '/keys')
        ed.pendingKeys = []
        ed.selKeyId = ed.keys[0]?.id || ''
        ed.dirty = false
        ed.original = structuredClone(ed.p)
        if (!silent) toast('供应商已保存' + (r.fetchedCount ? `，并拉取了 ${r.fetchedCount} 个模型` : ''))
        if (closeAfter && ctx.onSaved) { ctx.onSaved(r); return r }
        if (!closeAfter) { draw(); if (ctx.onSavedBackground) ctx.onSavedBackground(r) }
        return r
      }

      const payload = { name: document.getElementById('pe-name')?.value.trim() || p.name, baseUrl: baseVal, npm: document.getElementById('pe-npm')?.value.trim() || p.npm, kind: p.kind, enabled: p.enabled, models: p.models, options, headers }
      return api('/providers/' + encodeURIComponent(p.id), { method: 'PUT', body: JSON.stringify(payload) }).then((saved) => {
        ed.p = structuredClone(saved)
        ed.p.options = { ...ed.p.options, ...payload.options, ...saved.options }
        ed.original = structuredClone(ed.p)
        ed.dirty = false
        if (!silent) toast('供应商已保存')
        return saved
      })
    }

    function openModelSettings(preselectIdx) {
      const models = ed.p.models || []
      if (!models.length) return toast('模型列表为空', 'error')
      openModal({
          title: '模型设置（上下文 / 推理 / 价格 / 分类标签）', okText: '应用到模型',
          body: `
            <div class="flex flex-col gap-3">
              <div><label class="mb-1 block text-[12px] text-muted">选择要修改的模型</label><select id="ms-id" class="mp-select mono w-full">${models.map((m, i) => `<option value="${i}">${esc(m.id)}</option>`).join('')}</select></div>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="mb-1 block text-[12px] text-muted">上下文窗口（如 200000 或 1m）</label><input id="ms-ctx" class="mp-input mono w-full" /></div>
                <div><label class="mb-1 block text-[12px] text-muted">最大输出 tokens</label><input id="ms-out" type="number" class="mp-input mono w-full" /></div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="mb-1 block text-[12px] text-muted">输入价格 $/百万 tokens</label><input id="ms-pin" type="number" step="0.01" class="mp-input mono w-full" /></div>
                <div><label class="mb-1 block text-[12px] text-muted">输出价格 $/百万 tokens</label><input id="ms-pout" type="number" step="0.01" class="mp-input mono w-full" /></div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="mb-1 block text-[12px] text-muted">模型类型（媒体模型 / 端点路由）</label><select id="ms-kind" class="mp-select w-full">${KINDS.map((k) => `<option value="${esc(k.value)}">${esc(k.label)}${k.endpoint ? ' · ' + esc(k.endpoint) : ''}</option>`).join('')}</select></div>
                <div><label class="mb-1 block text-[12px] text-muted">积分倍率（如 4 = 4×，留空为无）</label><div class="flex items-center gap-1.5"><input id="ms-rate" type="number" step="0.001" min="0" class="mp-input mono w-full" placeholder="例如 1.6" /><span class="text-[11px] text-muted">原价</span><input id="ms-rate-was" type="number" step="0.001" min="0" class="mp-input mono w-[86px]" placeholder="划线价" /></div></div>
              </div>
              <div class="flex items-center gap-5">
                <label class="flex items-center gap-2 text-[12.5px]"><input type="checkbox" id="ms-reasoning" class="pe-check" />支持推理 reasoning</label>
                <label class="flex items-center gap-2 text-[12.5px]"><input type="checkbox" id="ms-free" class="pe-check" />套餐免费模型 free</label>
              </div>
              <div><label class="mb-1 block text-[12px] text-muted">自定义展示标签 tag（最多 16 字）</label><input id="ms-tag" class="mp-input w-full" maxlength="16" /></div>
            </div>`,
          onMount(body) {
            const fill = () => {
              const m = models[Number(body.querySelector('#ms-id').value)]
              body.querySelector('#ms-ctx').value = m.limit?.context || ''
              body.querySelector('#ms-out').value = m.limit?.output || ''
              body.querySelector('#ms-pin').value = m.cost?.input ?? ''
              body.querySelector('#ms-pout').value = m.cost?.output ?? ''
              body.querySelector('#ms-kind').value = kindOfModel(m)
              body.querySelector('#ms-rate').value = m.rate ?? ''
              body.querySelector('#ms-rate-was').value = m.rateWas ?? ''
              body.querySelector('#ms-reasoning').checked = Boolean(m.reasoning)
              body.querySelector('#ms-free').checked = Boolean(m.free)
              body.querySelector('#ms-tag').value = m.tag || ''
            }
            body.querySelector('#ms-id').onchange = fill
            if (typeof preselectIdx === 'number' && preselectIdx >= 0 && preselectIdx < models.length) body.querySelector('#ms-id').value = String(preselectIdx)
            fill()
          },
          async onOk(body) {
            const m = ed.p.models[Number(body.querySelector('#ms-id').value)]
            const ctxVal = parseContextSize(body.querySelector('#ms-ctx').value) || undefined
            m.limit = { ...(m.limit || {}), context: ctxVal, output: Number(body.querySelector('#ms-out').value || 0) || undefined }
            const pin = body.querySelector('#ms-pin').value, pout = body.querySelector('#ms-pout').value
            if (pin !== '' || pout !== '') m.cost = { ...(m.cost || {}), input: Number(pin || 0), output: Number(pout || 0) }
            const kindVal = body.querySelector('#ms-kind').value || ''
            if (kindVal) m.kind = kindVal; else delete m.kind
            const rateVal = body.querySelector('#ms-rate').value, rateWasVal = body.querySelector('#ms-rate-was').value
            if (rateVal !== '' && Number(rateVal) > 0) m.rate = Number(rateVal); else delete m.rate
            if (rateWasVal !== '' && Number(rateWasVal) > 0) m.rateWas = Number(rateWasVal); else delete m.rateWas
            m.reasoning = body.querySelector('#ms-reasoning').checked
            m.free = body.querySelector('#ms-free').checked
            m.tag = body.querySelector('#ms-tag').value.trim() || undefined
            markDirty(); draw()
            toast('模型参数已更新，点击底部「保存」持久化')
            return undefined
          },
        })
    }

    function bindEvents() {
      const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn }

      document.getElementById('pe-back').onclick = () => ctx.onBack()
      document.getElementById('pe-btn-close').onclick = () => ctx.onBack()
      on('pe-enabled-switch', (e) => {
        ed.p.enabled = !ed.p.enabled
        e.currentTarget.setAttribute('aria-checked', String(ed.p.enabled))
        markDirty()
      })
      on('pe-plan-seg', () => {})
      const regInline = document.getElementById('pe-region-inline')
      if (regInline) regInline.onchange = () => {
        const reg = ed.presetInfo.regions.find((r) => r.id === regInline.value)
        if (reg) {
          applyRegionToDraft(ed.p, reg)
          ed.planMode = ed.p.options.planMode || 'payg'
          markDirty()
          draw()
        } else {
          // back to preset default endpoints
          const pr = ed.presetInfo
          ed.p.base_url = pr.baseUrl; ed.p.kind = pr.kind; ed.p.npm = pr.npm
          ed.p.options.endpoints = pr.endpoints || {}; ed.p.options.anthropicUrl = pr.anthropicUrl || ''
          delete ed.p.options.regionId
          ed.planMode = /coding/i.test(pr.baseUrl) ? 'coding' : 'payg'
          ed.p.options.planMode = ed.planMode
          markDirty(); draw()
        }
      }
      document.querySelectorAll('#pe-plan-seg button').forEach((b) => b.onclick = () => {
        ed.planMode = b.dataset.plan
        document.querySelectorAll('#pe-plan-seg button').forEach((x) => x.classList.toggle('on', x === b))
        markDirty()
      })
      document.querySelectorAll('#pe-view-seg button').forEach((b) => b.onclick = () => {
        ed.filterTab = b.dataset.vt
        document.querySelectorAll('#pe-view-seg button').forEach((x) => x.classList.toggle('on', x === b))
        drawChips()
      })
      document.getElementById('pe-fam-sel').onchange = (e) => { ed.famFilter = e.target.value; drawChips() }
      const kindSel = document.getElementById('pe-kind-sel'); if (kindSel) kindSel.onchange = (e) => { ed.kindFilter = e.target.value; drawChips(); updateCountLabel() }
      document.querySelectorAll('[data-cat-f]').forEach((b) => b.onclick = () => {
        ed.catFilter = b.dataset.catF
        document.querySelectorAll('[data-cat-f]').forEach((x) => x.className = 'mp-badge' + (x.dataset.catF === ed.catFilter ? ' mp-badge-accent' : ''))
        drawChips()
      })

      const mq = document.getElementById('pe-model-q')
      if (mq) mq.oninput = () => { ed.searchQuery = mq.value; drawChips(); updateCountLabel() }
      on('pe-select-all', () => {
        const targets = computeVisible()
        for (const m of targets) m.disabled = false
        markDirty(); drawChips(); updateCountLabel()
        if (String(ed.searchQuery || '').trim()) toast(`已勾选当前筛选出的 ${targets.length} 个模型`)
      })
      on('pe-select-none', () => {
        const targets = computeVisible()
        for (const m of targets) m.disabled = true
        markDirty(); drawChips(); updateCountLabel()
        if (String(ed.searchQuery || '').trim()) toast(`已取消勾选当前筛选出的 ${targets.length} 个模型`)
      })
      on('pe-only-filter', () => {
        const targets = new Set(computeVisible())
        for (const m of ed.p.models) m.disabled = !targets.has(m)
        markDirty(); drawChips(); updateCountLabel()
        toast(`已只保留筛选出的 ${targets.size} 个模型，其余已取消勾选（点击「保存」生效）`)
      })

      on('pe-btn-pattern', () => {
        const pat = document.getElementById('pe-pattern').value.trim()
        if (!pat) return toast('请输入模型匹配模式，如 *glm*', 'error')
        let count = 0
        for (const m of ed.p.models) { if (matchPattern(pat, m.id)) { m.disabled = false; count++ } }
        if (!ed.p.options.modelPatterns) ed.p.options.modelPatterns = []
        if (!ed.p.options.modelPatterns.includes(pat)) ed.p.options.modelPatterns.push(pat)
        document.getElementById('pe-pattern').value = ''
        document.getElementById('pe-patterns').innerHTML = patternChipsHtml()
        bindPatternRemovers()
        document.getElementById('pe-model-count').textContent = `已选 ${ed.p.models.filter((x) => !x.disabled).length} / 共 ${ed.p.models.length} 个模型`
        markDirty(); drawChips()
        toast(count ? `模式命中并勾选了 ${count} 个模型` : '当前列表未命中已有模型，模式已保存，拉取新模型时会自动匹配')
      })
      bindPatternRemovers()

      on('pe-btn-add-id', () => {
        const inp = document.getElementById('pe-add-id')
        const ids = inp.value.split(',').map((s) => s.trim()).filter(Boolean)
        if (!ids.length) return
        for (const id of ids) {
          const existing = ed.p.models.find((m) => m.id === id)
          if (existing) existing.disabled = false
          else ed.p.models.push({ id, name: id, disabled: false, manual: true })
        }
        inp.value = ''
        markDirty(); drawChips(); draw()
        toast(`已添加 ${ids.length} 个模型到勾选列表`)
      })

      on('pe-btn-fetch', async () => {
        const btn = document.getElementById('pe-btn-fetch')
        btn.disabled = true; btn.textContent = '获取中…'
        try {
          // Persist current selection/settings first so backend merge preserves selection
          await saveProvider(true, false)
          const r = await api('/providers/' + encodeURIComponent(ed.p.id) + '/fetch-models', { method: 'POST', body: JSON.stringify({ keyId: ed.selKeyId || undefined }) })
          ed.p.models = r.models
          ed.p.options.fetchedAt = r.fetchedAt
          ed.original = structuredClone(ed.p)
          ed.dirty = false
          draw()
          toast(`已拉取 ${r.fetchedCount} 个模型（共 ${r.total} 个可选）`)
        } catch (e) { toast('获取模型失败：' + e.message, 'error') }
        finally { const b = document.getElementById('pe-btn-fetch'); if (b) { b.disabled = false; b.textContent = '重新获取模型' } }
      })

      on('pe-btn-clear-models', () => {
        confirmBox('清除已拉取的模型列表', '将从列表中移除由 /models 拉取的模型（手动添加的模型会保留），并清除「供应商列表」时间标记。', async () => {
          const kept = ed.p.models.filter((m) => !m.fetched)
          const manualOptions = { ...ed.p.options, fetchedAt: undefined }
          await api('/providers/' + encodeURIComponent(ed.p.id), { method: 'PUT', body: JSON.stringify({ models: kept, options: manualOptions }) })
          ed.p.models = kept
          ed.p.options.fetchedAt = undefined
          draw()
          toast('已清除拉取的模型列表')
        })
      })

      on('pe-btn-test-models', async () => {
        if (ed.isNew) { try { await saveProvider(true, false) } catch (e) { return showInlineErr('请先保存供应商后再测试模型：' + e.message) } }
        const selected = ed.p.models.filter((m) => !m.disabled).slice(0, 12)
        if (!selected.length) return toast('请先勾选至少一个模型再测试', 'error')
        openModal({
          title: `测试选中的 ${selected.length} 个模型`, hideOk: true, wide: true,
          body: '<div id="tm-results" class="flex flex-col gap-1.5"></div>',
          onMount(body) {
            const box = body.querySelector('#tm-results')
            box.innerHTML = selected.map((m, i) => `<div id="tm-row-${i}" class="flex items-center justify-between rounded-[7px] bg-pill px-3 py-2 text-[12.5px]"><span class="mono">${esc(m.id)}</span><span class="text-muted">排队中…</span></div>`).join('')
            ;(async () => {
              for (let i = 0; i < selected.length; i++) {
                const row = document.getElementById('tm-row-' + i)
                if (row) row.lastElementChild.innerHTML = '<span style="color:var(--accent)">测试中…</span>'
                try {
                  const r = await api('/providers/' + encodeURIComponent(ed.p.id) + '/test', { method: 'POST', body: JSON.stringify({ model: selected[i].id, maxTokens: 16 }) })
                  if (row) row.lastElementChild.innerHTML = r.ok ? `<span style="color:var(--green)">✓ ${r.ms} ms</span>` : `<span style="color:var(--red)">✕ ${r.status} ${esc(JSON.stringify(r.response?.error || '').slice(0, 80))}</span>`
                } catch (e) {
                  if (row) row.lastElementChild.innerHTML = `<span style="color:var(--red)">✕ ${esc(e.message.slice(0, 80))}</span>`
                }
              }
            })()
          },
        })
      })

      on('pe-btn-model-settings', () => openModelSettings(undefined))

      on('pe-btn-test-endpoint', async (e) => {
        const btn = e.currentTarget; btn.disabled = true; btn.textContent = '测试中…'
        const out = document.getElementById('pe-endpoint-result')
        out.textContent = ''
        try {
          await saveProvider(true, false)
          const r = await api('/providers/' + encodeURIComponent(ed.p.id) + '/test', { method: 'POST', body: '{}' })
          if (r.ok) out.innerHTML = `<span style="color:var(--green)">✓ 连接正常（${r.ms} ms，模型 ${esc(r.model)}）</span>`
          else out.innerHTML = `<span style="color:var(--red)">✕ 请求失败（HTTP ${r.status}）：${esc(JSON.stringify(r.response?.error || r.response).slice(0, 120))}</span>`
        } catch (err) { out.innerHTML = `<span style="color:var(--red)">✕ ${esc(err.message)}</span>` }
        finally { btn.disabled = false; btn.textContent = '测试' }
      })

      on('pe-only-groups', () => markDirty()); on('pe-fetch-auto', () => markDirty())
      on('pe-adv-toggle', () => {
        const b = document.getElementById('pe-adv-body')
        b.classList.toggle('hidden'); b.classList.toggle('flex')
        const ar = document.getElementById('pe-adv-arrow')
        if (ar) ar.textContent = b.classList.contains('flex') ? '⌃' : '⌄'
      })
      on('pe-ctx-apply', () => {
        const ctxSize = parseContextSize(document.getElementById('pe-ctx-batch').value)
        if (!ctxSize) return toast('无法识别的窗口大小，示例：1m 或 200000', 'error')
        let n = 0
        for (const m of ed.p.models) if (!m.disabled) { m.limit = { ...(m.limit || {}), context: ctxSize }; n++ }
        markDirty(); drawChips(); toast(`已将 ${n} 个已选模型的上下文窗口设为 ${contextLabelOf(ctxSize)}`)
      })

      // Account key box interactions
      on('pe-toggle-addkey', () => {
        if (ed.isNew) { document.getElementById('pe-addkey-inline').classList.remove('hidden'); document.getElementById('pe-new-key')?.focus(); return }
        document.getElementById('pe-addkey-inline').classList.toggle('hidden')
      })
      on('pe-submit-key', async () => {
        const keyEl = document.getElementById('pe-new-key')
        const labelEl = document.getElementById('pe-new-key-label')
        const key = keyEl.value.trim()
        if (!key) return toast('请输入 API Key', 'error')
        if (ed.isNew) {
          ed.pendingKeys.push({ key, label: labelEl.value.trim() })
          keyEl.value = ''; labelEl.value = ''
          document.getElementById('pe-key-list').innerHTML = keyRowsHtml()
          bindKeyRows()
          markDirty()
          toast('已加入待保存密钥（点击底部「保存」一并写入）')
          return
        }
        try {
          await api('/providers/' + encodeURIComponent(ed.p.id) + '/keys', { method: 'POST', body: JSON.stringify({ key, label: labelEl.value.trim() || undefined }) })
          ed.keys = await api('/providers/' + encodeURIComponent(ed.p.id) + '/keys')
          ed.selKeyId = ed.selKeyId || ed.keys[0]?.id || ''
          document.getElementById('pe-key-list').innerHTML = keyRowsHtml()
          keyEl.value = ''; labelEl.value = ''
          document.getElementById('pe-addkey-inline').classList.add('hidden')
          bindKeyRows()
          toast('已添加另一个密钥')
        } catch (e) { toast(e.message, 'error') }
      })
      bindKeyRows()

      // Footer actions
      on('pe-btn-save', async () => {
        const btn = document.getElementById('pe-btn-save')
        try {
          btn.disabled = true; btn.textContent = '保存中…'
          const eb = document.getElementById('pe-inline-error'); if (eb) eb.classList.add('hidden')
          if (ed.isNew) {
            await saveProvider(false, true)
          } else {
            const saved = await saveProvider(false)
            if (mode === 'modal' && ctx.onSaved) ctx.onSaved(saved)
            else { const dot = document.getElementById('pe-dirty'); if (dot) dot.classList.add('hidden') }
          }
        } catch (e) {
          showInlineErr('保存失败：' + e.message)
        } finally {
          const b2 = document.getElementById('pe-btn-save')
          if (b2) { b2.disabled = false; b2.textContent = '保存' }
        }
      })
      on('pe-btn-remove', () => confirmBox('移除供应商', `确定移除供应商 ${ed.p.id} 及其所有密钥？`, async () => {
        await api('/providers/' + encodeURIComponent(ed.p.id), { method: 'DELETE' })
        toast('供应商已移除')
        ctx.onBack()
      }))
      on('pe-btn-duplicate', () => {
        ctx.openAddModal?.(ed.p.options?.presetId || ed.p.id)
      })
      on('pe-btn-copy', async () => {
        try {
          const newId = (ed.p.id + '-copy').slice(0, 48)
          const r = await api('/providers', { method: 'POST', body: JSON.stringify({ id: newId, name: ed.p.name + ' (副本)', baseUrl: ed.p.base_url, kind: ed.p.kind, npm: ed.p.npm, models: ed.p.models, headers: ed.p.headers, options: ed.p.options }) })
          const firstKey = ed.keys[0]
          if (firstKey) { /* secrets masked via API; user re-enters key on new provider */ }
          toast('已复制为新供应商 ' + r.id + '（请在新供应商处重新添加密钥）')
          ctx.openEditor(r.id)
        } catch (e) { toast('复制失败：' + e.message, 'error') }
      })
      void fetchKeyListNote()
    }

    function bindKeyRows() {
      document.querySelectorAll('[data-del-pending]').forEach((b) => b.onclick = () => {
        ed.pendingKeys.splice(Number(b.dataset.delPending), 1)
        document.getElementById('pe-key-list').innerHTML = keyRowsHtml()
        bindKeyRows()
        markDirty()
      })
      document.querySelectorAll('[data-sel-key]').forEach((b) => b.onclick = () => { ed.selKeyId = b.dataset.selKey; document.getElementById('pe-key-list').innerHTML = keyRowsHtml(); bindKeyRows() })
      document.querySelectorAll('[data-del-key]').forEach((b) => b.onclick = () => confirmBox('删除密钥', '确定删除该账号密钥？', async () => {
        await api('/keys/' + encodeURIComponent(b.dataset.delKey), { method: 'DELETE' })
        ed.keys = await api('/providers/' + encodeURIComponent(ed.p.id) + '/keys')
        document.getElementById('pe-key-list').innerHTML = keyRowsHtml(); bindKeyRows()
        toast('密钥已删除')
      }))
      document.querySelectorAll('[data-rename-key]').forEach((b) => b.onclick = () => openModal({
        title: '密钥备注', okText: '保存',
        body: `<input id="kr-label" class="mp-input w-full" value="${esc(b.dataset.label || '')}" placeholder="例如 主账号 / Coding Plan" />`,
        async onOk() {
          await api('/keys/' + encodeURIComponent(b.dataset.renameKey), { method: 'PUT', body: JSON.stringify({ label: document.getElementById('kr-label').value.trim() || ed.p.id + ' key' }) })
          ed.keys = await api('/providers/' + encodeURIComponent(ed.p.id) + '/keys')
          document.getElementById('pe-key-list').innerHTML = keyRowsHtml(); bindKeyRows()
          toast('备注已保存')
        },
      }))
    }

    function bindPatternRemovers() {
      document.querySelectorAll('[data-rm-pat]').forEach((b) => b.onclick = () => {
        ed.p.options.modelPatterns.splice(Number(b.dataset.rmPat), 1)
        document.getElementById('pe-patterns').innerHTML = patternChipsHtml()
        bindPatternRemovers()
        markDirty()
      })
    }

    async function fetchKeyListNote() {}

    draw()
  }

  return { render }
};
