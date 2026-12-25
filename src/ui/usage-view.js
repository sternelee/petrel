/* petrel Usage view — aligned with magpie's Usage Overview (Allowances + stats + spend breakdown) and Requests tabs */
window.petrelCreateUsageView = function createUsageView(ctx) {
  const { api, toast, esc, openModal, confirmBox, go, state, openEditor } = ctx
  const refresh = ctx.refresh || (() => {})
  const rerender = (fresh) => { if (fresh) refresh(); return render() }
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s))

  function fmtSpanShort(sec) {
    const s = Number(sec || 0)
    if (!s) return ''
    if (s % 86400 === 0) return (s / 86400) + ' 天窗口'
    if (s % 3600 === 0) return (s / 3600) + ' 小时窗口'
    if (s % 60 === 0) return (s / 60) + ' 分钟窗口'
    return ''
  }

  function fmtResetIn(w) {
    let target = 0
    if (w.resetsAt !== undefined && w.resetsAt !== null && w.resetsAt !== '') {
      const t = w.resetsAt
      const n = typeof t === 'number' || /^\d+$/.test(String(t).trim()) ? Number(t) : NaN
      target = !Number.isNaN(n) ? (n < 1e12 ? n * 1000 : n) : Date.parse(String(t))
    } else if (w.resetSecs !== undefined) {
      target = Date.now() + Number(w.resetSecs) * 1000
    }
    if (!target || Number.isNaN(target)) return ''
    const diff = target - Date.now()
    if (diff <= 0) return '到期待刷新'
    const mins = Math.ceil(diff / 60000)
    if (mins < 60) return mins + ' 分钟后重置'
    if (mins < 48 * 60) return Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分后重置'
    return Math.floor(mins / 1440) + ' 天 ' + Math.floor((mins % 1440) / 60) + ' 小时后重置'
  }

  function winNameZh(name) {
    const m = {
      '5 hours': '5 小时', '5 Hours': '5 小时', '5h': '5 小时',
      '7 days': '7 天', '7 Days': '7 天', '30 days': '30 天', '30 Days': '30 天', 'Weekly': '每周额度', 'weekly': '每周额度',
      'Monthly': '每月额度', 'monthly': '每月额度', 'Daily': '每日额度', 'Plan': '套餐额度', 'Monthly limit': '月度额度', 'Month': '月度额度',
    }
    return m[name] || name
  }

  function maskAccountText(s, maskOn) {
    const str = String(s || '')
    if (!maskOn || !str) return str
    if (str.includes('@')) {
      const parts = str.split('@')
      return (parts[0].slice(0, 1) || '*') + '***@' + parts[1]
    }
    return str.slice(0, 1) + '***'
  }

  function renderQuotaWindowHtml(w) {
    if (w.balance !== undefined && w.balance !== null) {
      const valText = w.balanceText || (Number(w.balance).toLocaleString('en-US') + (w.unit ? ' ' + w.unit : ''))
      return `<div class="rounded-[8px] bg-pill px-3 py-2 flex items-center justify-between gap-2">
        <span class="text-[12px] text-fg2">${esc(winNameZh(w.name || '余额'))}</span>
        <span class="mono text-[13px] font-semibold text-fg">${esc(valText)}</span>
      </div>`
    }
    const hasPct = w.used !== undefined && w.used !== null && Number.isFinite(Number(w.used))
    const pct = hasPct ? Number(w.used) : undefined
    let rightText = ''
    if (pct !== undefined) {
      rightText = `<span class="mono font-semibold" style="color:${pct >= 90 ? 'var(--red)' : 'var(--fg)'}">${Number(pct.toFixed(2))}%</span>`
    } else if (w.display) {
      rightText = `<span class="text-[11.5px] text-muted">${esc(w.display)}</span>`
    }
    let detail = ''
    if (w.display && pct !== undefined) detail = w.display
    else if (w.amount !== undefined && w.limit !== undefined) detail = Number(w.amount).toLocaleString() + ' / ' + Number(w.limit).toLocaleString() + (w.unit ? ' ' + w.unit : '')
    const resetTxt = fmtResetIn(w)
    const spanTxt = fmtSpanShort(w.span)
    const metaLeft = detail || spanTxt || ''
    const metaRight = resetTxt || (!detail ? '' : spanTxt)
    const barColor = pct === undefined ? 'var(--green)' : pct >= 90 ? 'var(--red)' : pct >= 70 ? 'var(--amber)' : 'var(--green)'
    return `<div class="py-1.5">
      <div class="mb-1 flex items-center justify-between gap-2 text-[12px]">
        <div class="flex flex-wrap items-center gap-1.5 text-fg2">
          <span>${esc(winNameZh(w.name || '额度'))}</span>
          ${w.aside ? '<span class="mp-badge" style="height:16px;font-size:10px" title="旁路窗口：用完不影响路由">不计路由</span>' : ''}
          ${w.free ? '<span class="mp-badge mp-badge-green" style="height:16px;font-size:10px">免费</span>' : ''}
        </div>
        ${rightText}
      </div>
      ${pct !== undefined || w.amount !== undefined ? `<div class="mp-quota-track relative" style="position:relative;height:6px">
        <div class="mp-quota-fill" style="width:${Math.min(100, Math.max(pct !== undefined && pct > 0 ? 2 : 0, pct || 0))}%;background:${barColor}"></div>
        ${w.marker !== undefined ? `<span title="供应商标记位置" style="position:absolute;left:${Math.min(100, Number(w.marker))}%;top:-2px;bottom:-2px;width:2px;background:var(--fg);opacity:.6"></span>` : ''}
      </div>` : ''}
      ${metaLeft || metaRight ? `<div class="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted"><span class="truncate">${esc(metaLeft)}</span><span class="flex-none">${esc(metaRight)}</span></div>` : ''}
    </div>`
  }

  function localStatLine(st) {
    if (!st) return ''
    const calls = Number(st.calls || 0)
    const inp = Number(st.input_tokens || 0).toLocaleString()
    const out = Number(st.output_tokens || 0).toLocaleString()
    const cost = Number(st.cost || 0).toFixed(4)
    return `<div class="mt-2.5 rounded-[8px] px-3 py-2 text-[11.5px] text-muted" style="background:var(--card-2);border:.5px solid var(--line-2)">本周期网关调用 <span class="font-medium text-fg">${calls}</span> 次 · Token ${inp} / ${out} · 估算 $${cost}</div>`
  }

  function usageHeadHtml(view, period, maskOn) {
    return `<div class="flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <div class="seg">${[['overview', '概览与额度'], ['requests', '调用记录']].map(([k, l]) => `<button type="button" class="${view === k ? 'on' : ''}" data-uview="${k}">${l}</button>`).join('')}</div>
        <div class="seg">${[['today', '今天'], ['7d', '近 7 天'], ['30d', '近 30 天']].map(([k, l]) => `<button type="button" class="${period === k ? 'on' : ''}" data-uperiod="${k}">${l}</button>`).join('')}</div>
      </div>
      <div class="flex items-center gap-2">
        <button type="button" class="mp-btn mp-btn-sm" id="us-mask" title="打码账号邮箱与名称，方便截图分享" style="${maskOn ? 'background:var(--accent-soft);color:var(--accent)' : ''}">${maskOn ? '已隐藏账号 ✓' : '隐藏账号'}</button>
        <button type="button" class="mp-btn mp-btn-sm" id="us-reload">刷新</button>
      </div>
    </div>`
  }

  function bindUsageHead(rerenderFn) {
    const rr = rerenderFn || rerender
    $$('[data-uview]').forEach((b) => { b.onclick = () => { state.usageView = b.dataset.uview; rr() } })
    $$('[data-uperiod]').forEach((b) => { b.onclick = () => { state.usagePeriod = b.dataset.uperiod; rr() } })
    const maskBtn = $('#us-mask')
    if (maskBtn) maskBtn.onclick = () => {
      state.maskAccounts = !state.maskAccounts
      try { localStorage.setItem('petrel_mask_accounts', state.maskAccounts ? '1' : '0') } catch {}
      rr()
    }
    const reloadBtn = $('#us-reload')
    if (reloadBtn) reloadBtn.onclick = () => rr(true)
  }

  async function render() {
    const period = ['today', '7d', '30d'].includes(state.usagePeriod) ? state.usagePeriod : 'today'
    state.usagePeriod = period
    const view = state.usageView === 'requests' ? 'requests' : 'overview'
    const maskOn = Boolean(state.maskAccounts)
    const gBy = state.usageGroupBy || 'provider'

    if (view === 'requests') {
      const u = await api('/usage?period=' + encodeURIComponent(period) + '&limit=150')
      document.getElementById('view').innerHTML = `
        ${usageHeadHtml(view, period, maskOn)}
        <div class="mp-card mt-4 overflow-hidden">
          <div class="px-4 pt-3.5 pb-2 flex items-center justify-between"><span class="text-[13.5px] font-semibold">调用记录</span><span class="text-[11.5px] text-muted">所选周期共 ${u.summary.calls} 次 · 显示最近 ${u.recent.length} 条</span></div>
          <div class="overflow-x-auto"><table class="mp-table">
            <thead><tr><th>时间</th><th>请求模型</th><th>供应商</th><th>状态</th><th>Token 入/出</th><th>耗时</th><th>费用</th><th>脱敏</th></tr></thead>
            <tbody>${u.recent.map((r) => `<tr>
              <td class="text-muted whitespace-nowrap">${new Date(r.ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
              <td class="mono text-[12px]">${esc(r.requested_model)}</td>
              <td class="mono text-muted">${esc(r.provider_id || '—')}</td>
              <td>${r.status < 400 ? `<span class="mp-badge mp-badge-green"><i class="mp-dot"></i>${r.status}</span>` : `<span class="mp-badge mp-badge-red" title="${esc(r.error_type)}">✕ ${r.status}</span>`}</td>
              <td class="mono text-muted">${r.input_tokens} / ${r.output_tokens}</td>
              <td class="mono text-muted">${r.ms} ms</td>
              <td class="mono text-muted">$${Number(r.cost || 0).toFixed(5)}</td>
              <td>${r.redacted ? '<span class="mp-badge mp-badge-accent">已脱敏</span>' : '<span class="text-muted">—</span>'}</td>
            </tr>`).join('') || '<tr><td colspan="8" class="py-12 text-center text-muted">该周期内暂无请求记录</td></tr>'}</tbody>
          </table></div>
        </div>`
      bindUsageHead(rerender)
      return
    }

    const data = await api('/allowances?period=' + encodeURIComponent(period))
    const s = data.totals || {}
    const cards = data.cards || []
    const actionMap = new Map()

    const renderOneCard = (c, ci) => {
      const titleIcon = window.brandIconHtml ? window.brandIconHtml(c.provider + ' ' + c.providerName, 22) : ''
      let body = ''
      if (c.windows && c.windows.length) body += `<div class="flex flex-col gap-1">${c.windows.map(renderQuotaWindowHtml).join('')}</div>`
      if (c.error) {
        body += `<div class="mt-2 rounded-[8px] px-3 py-2 text-[12px]" style="background:var(--red-soft);color:var(--red)">${esc(String(c.error).slice(0, 240))}</div>`
        if (c.signIn === 'expired' || c.error) {
          if (c.kind === 'plugin' && c.signIn === 'expired') body += `<div class="mt-2"><button type="button" class="mp-btn mp-btn-sm" data-u-go-plugins="1">前往插件重新登录</button></div>`
          else if (c.kind !== 'plugin') body += `<div class="mt-2"><button type="button" class="mp-btn mp-btn-sm" data-u-edit-prov="${esc(c.provider)}">去供应商更新密钥</button></div>`
        }
      }
      if (!c.windows?.length && !c.error && c.kind === 'plugin') {
        body += '<p class="m-0 py-2 text-[12px] text-muted">插件未返回额度窗口。</p>'
      }
      if (c.kind === 'provider-plan') {
        if (c.stats) body += localStatLine(c.stats)
        if (!c.windows?.length && !c.error) body += '<p class="m-0 mt-2 text-[12px] text-muted">该密钥未返回套餐额度窗口（按量付费密钥可能没有套餐）。</p>'
      } else if (c.kind !== 'plugin' || c.kind === 'plugin-local') {
        const st = c.stats
        const tokSum = st ? Number(st.input_tokens || 0) + Number(st.output_tokens || 0) : 0
        if (c.budgetTokens > 0) {
          const bpct = Math.min(100, Math.round((tokSum / c.budgetTokens) * 100))
          body += `<div class="mt-3"><div class="mb-1 flex justify-between text-[12px]"><span class="text-muted">Token 预算（所选周期）</span><span class="mono">${tokSum.toLocaleString()} / ${c.budgetTokens.toLocaleString()}</span></div><div class="mp-quota-track"><div class="mp-quota-fill" style="width:${bpct}%"></div></div></div>`
        }
        body += st ? localStatLine(st) : `<p class="m-0 mt-2 text-[12px] text-muted">${c.windows?.length ? '' : '本周期暂无网关调用记录。'}可在供应商高级选项中配置 balanceUrl（余额接口）或 tokenBudget（周期预算）跟踪额度。</p>`
      } else if (c.stats) {
        body += localStatLine(c.stats)
      }
      if (c.until || c.renew) {
        body += `<div class="mt-1.5 text-[11px] text-muted">${c.until ? '套餐到期：' + esc(String(c.until).slice(0, 10)) : ''}${c.renew ? (c.until ? ' · ' : '') + '续费：' + esc(c.renew) : ''}</div>`
      }
      if (c.actions && c.actions.length && c.keyId) {
        body += `<div class="mt-2.5 flex flex-wrap gap-1.5" style="border-top:.5px solid var(--line-2);padding-top:9px">${c.actions.map((a) => {
          const k = `${ci}:${a.id}`
          actionMap.set(k, { pid: c.provider, keyId: c.keyId, action: a })
          return `<button type="button" class="mp-btn mp-btn-sm" data-u-act="${esc(k)}" title="${esc(a.confirm || '')}">${esc(a.label)}</button>`
        }).join('')}</div>`
      }
      if (c.oauthKind) {
        body += `<div class="mt-2.5 flex items-center justify-between gap-2" style="border-top:.5px solid var(--line-2);padding-top:9px">
          <span class="text-[11px] text-muted">${c.signIn ? '凭证失效，需重新授权' : 'OAuth 订阅 · 自动续期令牌'}</span>
          <button type="button" class="mp-btn mp-btn-sm ${c.signIn ? 'mp-btn-primary' : ''}" data-oauth-relogin="${esc(c.oauthKind)}" data-provider="${esc(c.provider)}">${c.signIn ? '重新授权登录' : '管理 / 新账号授权'}</button>
        </div>`
      }
      const subLabel = c.kind === 'plugin' ? (c.accountLabel || c.provider) : (c.oauthKind ? `OAuth 订阅授权账号` : `${c.keyCount || 0} 个 API 密钥 · ${period === 'today' ? '今日' : period === '7d' ? '近 7 天' : '近 30 天'}用量`)
      return `<div class="mp-card flex flex-col p-4">
        <div class="mb-2.5 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">${titleIcon}<span class="text-[13.5px] font-semibold text-fg">${esc(c.providerName)}</span>${c.plan ? `<span class="mp-badge mp-badge-accent">${esc(c.plan)}</span>` : ''}</div>
            <div class="mt-0.5 truncate text-[11.5px] text-muted">${esc(maskAccountText(c.accountLabel || subLabel, maskOn))}${c.user && !maskOn ? ' · ' + esc(c.user) : ''}</div>
          </div>
          ${c.off ? '<span class="mp-badge">已停用</span>' : (c.error ? `<span class="mp-badge mp-badge-red">异常</span>` : `<span class="inline-flex items-center gap-1 text-[11px] text-muted"><i class="mp-dot"></i></span>`)}
        </div>
        ${body}
      </div>`
    }

    const activeCards = cards.filter((c) => !c.off)
    const offCards = cards.filter((c) => c.off)
    const cardsHtml = activeCards.map((c, ci) => renderOneCard(c, ci)).join('')
    const offFoldHtml = offCards.length ? `<details class="mt-4 rounded-[10px] bg-pill px-4 py-2.5"><summary class="cursor-pointer text-[12px] text-muted">已停用的供应商（${offCards.length}）· 点击展开查看</summary><div class="mt-3 grid gap-3.5" style="grid-template-columns:repeat(auto-fill,minmax(310px,1fr))">${offCards.map((c, i) => renderOneCard(c, 1000 + i)).join('')}</div></details>` : ''

    const bars = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)']
    let bRows = []
    if (gBy === 'provider') {
      bRows = (s.byProvider || []).map((r) => ({ label: r.provider_id || 'unknown', brand: r.provider_id || '', calls: r.calls, cost: Number(r.cost || 0) }))
    } else if (gBy === 'key') {
      bRows = (s.byKey || []).map((r) => ({ label: r.gateway_key_id ? '密钥 ' + r.gateway_key_id : '默认口令 / 未记录密钥', brand: '', calls: r.calls, cost: Number(r.cost || 0) }))
    } else {
      bRows = (s.models || []).map((r) => ({ label: r.model, brand: r.model, calls: r.calls, cost: Number(r.cost || 0) }))
    }
    const maxCalls = Math.max(1, ...bRows.map((r) => Number(r.calls || 0)))

    document.getElementById('view').innerHTML = `
      ${usageHeadHtml(view, period, maskOn)}
      <div class="mt-4 mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
        <div class="flex items-center gap-2"><h2 class="m-0 text-[13.5px] font-semibold">额度（Allowances）</h2><span class="mp-badge">${cards.length} 张卡片</span></div>
        <div class="flex items-center gap-1.5">
          ${data.hasCheckin ? '<button type="button" class="mp-btn mp-btn-sm mp-btn-ghost" id="us-checkin-all">全部签到</button>' : ''}
          <button type="button" class="mp-btn mp-btn-sm" id="us-refresh-quotas">刷新额度</button>
        </div>
      </div>
      ${activeCards.length ? `<div class="grid gap-3.5" style="grid-template-columns:repeat(auto-fill,minmax(310px,1fr))">${cardsHtml}</div>` : `<div class="mp-card py-10 px-5 text-center"><p class="m-0 text-[13px] text-fg2">暂无额度卡片</p><p class="mt-1.5 mb-3 text-[12px] text-muted">添加 API 供应商，或在「插件」页登录支持套餐查询的供应商插件（如 OpenKodo、Factory）后，这里会显示它们的套餐额度与用量窗口。</p><button type="button" class="mp-btn mp-btn-sm" id="us-go-providers">去添加供应商</button></div>`}

      ${offFoldHtml}

      <div class="mt-5 mb-2.5 px-1"><h2 class="m-0 text-[13.5px] font-semibold">本周期花费与用量</h2></div>
      <div class="grid grid-cols-4 gap-3 max-lg:grid-cols-2">
        ${[['调用次数', Number(s.calls || 0).toLocaleString(), `错误 ${s.errors || 0} 次`], ['输入 Token', Number(s.input_tokens || 0).toLocaleString(), `缓存读取 ${Number(s.cache_read_tokens || 0).toLocaleString()}`], ['输出 Token', Number(s.output_tokens || 0).toLocaleString(), `平均耗时 ${Math.round(s.avg_ms || 0)} ms`], ['估算花费', '$' + Number(s.cost || 0).toFixed(4), '按模型公开单价估算']].map(([t, v, h]) => `<div class="mp-card p-4"><div class="text-[12px] text-muted">${t}</div><div class="mt-1.5 text-[23px] font-semibold tracking-tight">${v}</div><div class="mt-1.5 text-[11.5px] text-muted">${h}</div></div>`).join('')}
      </div>
      <div class="mp-card mt-4 p-5">
        <div class="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <h3 class="m-0 text-[13.5px] font-semibold">用量分布</h3>
          <div class="seg">${[['provider', '按供应商'], ['model', '按模型'], ['key', '按网关密钥']].map(([k, l]) => `<button type="button" class="${gBy === k ? 'on' : ''}" data-gby="${k}">${l}</button>`).join('')}</div>
        </div>
        ${bRows.length ? `<div class="flex flex-col gap-2.5">${bRows.map((r, i) => `
          <div class="flex items-center gap-3">
            <div class="flex w-[230px] flex-none items-center gap-2 min-w-0 max-md:w-[130px]">${window.brandIconHtml && r.brand ? window.brandIconHtml(r.brand, 15) : ''}<span class="truncate text-[12px] text-fg2" title="${esc(r.label)}">${esc(r.label)}</span></div>
            <div class="mp-quota-track flex-1" style="height:9px"><div class="mp-quota-fill" style="width:${Math.max(3, Math.round(Number(r.calls) / maxCalls * 100))}%;background:${bars[i % 6]}"></div></div>
            <span class="mono w-[145px] text-right text-[11.5px] text-muted">${r.calls} 次 · $${r.cost.toFixed(3)}</span>
          </div>`).join('')}</div>` : '<p class="m-0 text-[12.5px] text-muted">该周期内还没有网关调用记录，分组花费统计将在产生流量后显示。</p>'}
      </div>`

    bindUsageHead(rerender)
    $('#us-go-providers')?.addEventListener('click', () => { state.addingProvider = true; go('providers') })
    $('#us-refresh-quotas')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = '刷新中…'
      try { await rerender(true) } finally { if (b.isConnected) { b.disabled = false; b.textContent = '刷新额度' } }
    })
    $('#us-checkin-all')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = '签到中…'
      try {
        const r = await api('/checkin/run', { method: 'POST', body: JSON.stringify({ force: true }) })
        toast(`签到完成：执行 ${r.ran} 个账号（${r.results.map((x) => x.provider + '=' + x.outcome).slice(0, 5).join(', ')}）`)
      } catch (err) { toast(err.message, 'error') }
      render()
    })
    $$('[data-gby]').forEach((b) => { b.onclick = () => { state.usageGroupBy = b.dataset.gby; render() } })
    $$('[data-u-go-plugins]').forEach((b) => { b.onclick = () => go('plugins') })
    $$('[data-u-edit-prov]').forEach((b) => { b.onclick = () => { if (openEditor) openEditor(b.dataset.uEditProv) } })
    $$('[data-u-act]').forEach((btn) => {
      btn.onclick = () => {
        const entry = actionMap.get(btn.dataset.uAct)
        if (!entry) return
        const runIt = async () => {
          btn.disabled = true
          try {
            const r = await api('/plugins/' + encodeURIComponent(entry.pid) + '/accounts/' + encodeURIComponent(entry.keyId) + '/action', { method: 'POST', body: JSON.stringify({ id: entry.action.id }) })
            if (r.url && String(r.url).startsWith('https://')) window.open(r.url, '_blank', 'noopener')
            toast(r.message || (r.messages ? Object.values(r.messages)[0] : '') || '操作完成')
            await render()
          } catch (err) { toast(err.message, 'error'); btn.disabled = false }
        }
        if (entry.action.confirm) confirmBox('确认执行操作', entry.action.confirm, runIt)
        else runIt()
      }
    })
  }

  return { render }
}
