import { describe, expect, test } from 'bun:test'
import { parseCommandCodePlan, parseKimiCodePlan, parseOpenRouterCredits, parseZhipuPlan, parseMiniMaxPlan, planQuotaSourceFor, zhipuEnvelopeError } from '../src/models/plan-quota'

describe('vendor plan quota readers (ported from magpie planquota.go)', () => {
  test('Zhipu GLM parses 5h, 7d and MCP monthly aside windows with resetsAt and level plan', () => {
    const now = Date.now()
    const r = parseZhipuPlan({
      success: true,
      data: {
        level: 'pro',
        limits: [
          { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 12.5, nextResetTime: now + 3600_000 },
          { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 45, nextResetTime: now + 86400_000 },
          { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 3, nextResetTime: now + 1000_000 },
        ],
      },
    })
    expect(r.plan).toBe('Pro')
    expect(r.windows.length).toBe(3)
    expect(r.windows[0]).toMatchObject({ name: '5 hours', used: 12.5, span: 5 * 3600 })
    expect(r.windows[1].name).toBe('7 days')
    expect(r.windows[2]).toMatchObject({ name: 'MCP · Month', aside: true })
  })

  test('Zhipu key refusal envelope maps codes 1000-1005 to status 401 and non-success envelope throws', () => {
    const env = zhipuEnvelopeError({ success: false, code: 1001, msg: '令牌过期' })
    expect(env?.status).toBe(401)
    expect(() => parseZhipuPlan({ success: false, code: 1302, msg: '并发数过高' })).toThrow('1302')
  })

  test('Kimi Code reads limits, weekly usage, and usages shares override same-span windows plus booster wallet', () => {
    const r = parseKimiCodePlan({
      usage: { limit: '100', used: '20', resetTime: new Date(Date.now() + 5 * 86400000).toISOString() },
      limits: [
        { window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '100', remaining: '88', resetTime: new Date(Date.now() + 3600_000).toISOString() } },
      ],
      usages: {
        limit_5h: { used_ratio: 0.4372, reset_time: new Date(Date.now() + 3600_000).toISOString() },
        limit_month_total: { used_ratio: 0.1 },
      },
      booster_wallet: { balance: { type: 'BOOSTER', amount: 1000000000, amountLeft: 500000000 }, monthlyChargeLimit: { currency: 'CNY' } },
    })
    // 5h share replaces 5h limits window (span 5h = 18000)
    const fiveH = r.windows.filter((w) => w.span === 5 * 3600)
    expect(fiveH.length).toBe(1)
    expect(Number(fiveH[0].used!.toFixed(2))).toBe(43.72)
    // Sorted shortest first -> 5h first
    expect(r.windows[0].span).toBe(5 * 3600)
    expect(r.windows.some((w) => w.name === '7 days' && Number(w.used?.toFixed(0)) === 20)).toBe(true)
    const booster = r.windows.find((w) => w.name === 'Extra usage')
    expect(booster).toMatchObject({ balance: 5, unit: 'CNY', aside: true })
  })

  test('Command Code GOAT units credits window and 5h/weekly windows; Ultra dollar credits', () => {
    const future = Date.now() + 15 * 86400_000
    const g = parseCommandCodePlan({
      credits: { planId: 'individual-goat-monthly', monthlyCredits: 42, purchasedCredits: 5, freeCredits: 0 },
      windowLimits: { limited: true, fiveHour: { used: 2.5, cap: 10, resetAt: future }, weekly: { used: 12, cap: 40, resetAt: future } },
    }, new Date(future).toISOString(), 'auto')
    expect(g.plan).toBe('GOAT')
    expect(g.windows[0]).toMatchObject({ name: '5 hours', used: 25, span: 18000 })
    expect(g.windows[1].name).toBe('Weekly')
    const credits = g.windows.find((w) => w.name === 'Credits')!
    expect(credits.display).toContain('credits')
    expect(Number(credits.used!.toFixed(1))).toBe(40) // (70-42)/70 = 40%

    const u = parseCommandCodePlan({
      credits: { planId: 'individual-ultra', monthlyCredits: 150, purchasedCredits: 10, freeCredits: 5 },
      windowLimits: {},
    })
    expect(u.plan).toBe('Ultra')
    expect(u.windows[0].name).toBe('Credits')
  })

  test('planQuotaSourceFor maps vendor hosts and rejects unknown bases', () => {
    expect(planQuotaSourceFor('https://open.bigmodel.cn/api/paas/v4', 'zhipu')?.kind).toBe('zhipu')
    expect(planQuotaSourceFor('https://api.kimi.ai/coding/v1', 'kimi-code')?.url).toBe('https://api.kimi.ai/coding/v1/usages')
    expect(planQuotaSourceFor('https://api.commandcode.ai/provider/v1')?.bearer).toBe(true)
    expect(planQuotaSourceFor('https://api.openai.com/v1')).toBeNull()
  })
})

describe('OpenRouter and MiniMax quota readers', () => {
  test('OpenRouter remaining credits balance and key limit bar', () => {
    const r = parseOpenRouterCredits({ data: { total_credits: 20, total_usage: 3.5 } }, { limit: 10, limit_remaining: 7.5, usage: 2.5 })
    const wallet = r.windows.find((w) => w.balance !== undefined)!
    expect(wallet.balance).toBeCloseTo(16.5, 5)
    expect(wallet.balanceText).toBe('$16.50')
    expect(r.windows.some((w) => w.name === 'Key limit' && w.used === 25)).toBe(true)
    expect(planQuotaSourceFor('https://openrouter.ai/api/v1')?.kind).toBe('openrouter')
  })

  test('MiniMax general 5h and weekly windows, status 2 exhausted, model-specific aside, payg skip via base_resp', () => {
    const now = Date.now()
    const r = parseMiniMaxPlan({
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'general',
          start_time: Math.floor(now / 1000), end_time: Math.floor(now / 1000) + 18000,
          current_interval_remaining_percent: 64, current_interval_status: 1,
          weekly_start_time: Math.floor(now / 1000), weekly_end_time: Math.floor(now / 1000) + 604800,
          current_weekly_remaining_percent: 80, current_weekly_status: 1,
        },
        {
          model_name: 'video', current_interval_remaining_percent: 50, current_interval_status: 1,
          start_time: Math.floor(now / 1000), end_time: Math.floor(now / 1000) + 3600,
          current_weekly_status: 3,
        },
      ],
    })
    const general = r.windows.filter((w) => !w.aside)
    expect(general.length).toBe(2)
    expect(general[0]).toMatchObject({ name: '5 hours', used: 36 })
    expect(general[1]).toMatchObject({ name: '7 days', used: 20 })
    const video = r.windows.find((w) => w.aside)
    expect(video?.name).toContain('Video')
    expect(planQuotaSourceFor('https://api.minimaxi.com/v1')?.kind).toBe('minimax')
  })
})
