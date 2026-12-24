import { describe, expect, test } from 'bun:test'
import {
  adaptClaudeSubscriptionBody,
  adaptCodexBody,
  buildClaudeAuthUrl,
  buildCodexAuthUrl,
  claudeModelHeaders,
  codexModelHeaders,
  decodeJwtPayload,
  extractCodexAccountInfo,
  formatPlanName,
  makePkce,
  parseClaudeOauthUsage,
  parseCodexWhamUsage,
  parsePastedCode,
} from '../src/models/subscription-oauth'

function fakeJwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'RS256' })}.${b64(payload)}.sig`
}

describe('subscription OAuth PKCE & URLs', () => {
  test('makePkce generates S256 verifier/challenge and state', async () => {
    const { verifier, challenge, state } = await makePkce()
    expect(verifier.length).toBe(43)
    expect(verifier).not.toContain('=')
    expect(challenge.length).toBe(43)
    expect(challenge).not.toBe(verifier)
    expect(state).toMatch(/^[0-9a-f]{48}$/)
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
    expect(Array.from(digest).length).toBe(32)
  })

  test('authorize URLs carry official client IDs, scopes and challenge', () => {
    const u = new URL(buildCodexAuthUrl('ch123', 'st123'))
    expect(u.host).toBe('auth.openai.com')
    expect(u.searchParams.get('client_id')).toBe('app_EMoamEEZ73f0CkXaXp7hrann')
    expect(u.searchParams.get('code_challenge')).toBe('ch123')
    expect(u.searchParams.get('redirect_uri')).toBe('http://localhost:1455/auth/callback')

    const c = new URL(buildClaudeAuthUrl('ch456', 'st456'))
    expect(c.searchParams.get('client_id')).toBe('9d1c250a-e61b-44d9-88ed-5944d1962f5e')
    expect(c.searchParams.get('code')).toBe('true')
    expect(c.searchParams.get('redirect_uri')).toBe('https://platform.claude.com/oauth/code/callback')
  })
})

describe('parsePastedCode', () => {
  test('parses code#state, full callback URL, query string and bare code', () => {
    expect(parsePastedCode('abc#st1', 'st1')).toEqual({ code: 'abc', state: 'st1' })
    expect(parsePastedCode('http://localhost:1455/auth/callback?code=xyz&state=st2', 'st2')).toEqual({ code: 'xyz', state: 'st2' })
    expect(parsePastedCode('?code=q1&state=st3', 'st3')).toEqual({ code: 'q1', state: 'st3' })
    expect(parsePastedCode('barecode', 'st4')).toEqual({ code: 'barecode', state: 'st4' })
  })

  test('rejects empty input and mismatched state', () => {
    expect(() => parsePastedCode('   ')).toThrow()
    expect(() => parsePastedCode('abc#other', 'st1')).toThrow(/state/)
  })
})

describe('Codex JWT claims & upstream adaptation', () => {
  test('extracts accountId, plan and email from id_token claims', () => {
    const tok = fakeJwt({ email: 'dev@example.com', 'https://api.openai.com/auth': { chatgpt_account_id: 'acc-123', chatgpt_plan_type: 'pro' } })
    expect(decodeJwtPayload(tok).email).toBe('dev@example.com')
    const info = extractCodexAccountInfo(tok)
    expect(info.accountId).toBe('acc-123')
    expect(info.email).toBe('dev@example.com')
    expect(formatPlanName(info.planRaw)).toBe('Pro')
  })

  test('adaptCodexBody strips unsupported fields and forces SSE/store false/instructions/include', () => {
    const out = adaptCodexBody({ model: 'm', max_output_tokens: 1000, temperature: 0.7, top_p: 0.9, input: [{ role: 'user', content: 'hi' }], reasoning: { effort: 'high' } }, 'gpt-5.5')
    expect(out.max_output_tokens).toBeUndefined()
    expect(out.temperature).toBeUndefined()
    expect(out.top_p).toBeUndefined()
    expect(out.store).toBe(false)
    expect(out.stream).toBe(true)
    expect(out.instructions).toContain('coding assistant')
    expect(out.tool_choice).toBe('auto')
    expect(out.parallel_tool_calls).toBe(true)
    expect(out.reasoning.summary).toBe('auto')
    expect(out.include).toContain('reasoning.encrypted_content')
  })

  test('codexModelHeaders uses Bearer, chatgpt-account-id, originator and codex UA (no OpenAI-Beta / x-api-key)', () => {
    const h = codexModelHeaders('at-1', 'acc-9')
    expect(h.authorization).toBe('Bearer at-1')
    expect(h['chatgpt-account-id']).toBe('acc-9')
    expect(h.originator).toBe('codex_cli_rs')
    expect(h['user-agent']).toContain('codex_cli_rs/')
    expect(h['openai-beta']).toBeUndefined()
    expect(h['x-api-key']).toBeUndefined()
  })
})

describe('Claude subscription headers and system blocks', () => {
  test('claudeModelHeaders uses OAuth Bearer and oauth beta flags without x-api-key', () => {
    const h = claudeModelHeaders('oat1', '0123456789abcdef0123456789abcdef')
    expect(h.authorization).toBe('Bearer oat1')
    expect(h['anthropic-beta']).toContain('oauth-2025-04-20')
    expect(h['anthropic-beta']).toContain('claude-code-20250219')
    expect(h['user-agent']).toContain('claude-cli/')
    expect((h as any)['x-api-key']).toBeUndefined()
  })

  test('adaptClaudeSubscriptionBody prepends billing block then identity block and keeps original system', () => {
    const b = adaptClaudeSubscriptionBody({ model: 'claude-sonnet-4-6', max_tokens: 1024, system: 'You are a terse bot.', messages: [] })
    expect(Array.isArray(b.system)).toBe(true)
    expect(b.system[0].text).toContain('x-anthropic-billing-header:')
    expect(b.system[1].text).toBe("You are Claude Code, Anthropic's official CLI for Claude.")
    expect(b.system[2].text).toBe('You are a terse bot.')
    expect(b.max_tokens).toBe(1024)
  })

  test('idempotent for already-present Claude Code identity and existing array system', () => {
    const b = adaptClaudeSubscriptionBody({ system: [{ type: 'text', text: "You are Claude Code, Anthropic's official CLI for Claude." }] })
    const identityCount = b.system.filter((x: any) => x.text.includes('official CLI for Claude')).length
    expect(identityCount).toBe(1)
    expect(b.system[0].text).toContain('x-anthropic-billing-header:')
  })
})

describe('subscription usage parsers', () => {
  test('parseCodexWhamUsage maps primary/secondary windows and plan', () => {
    const q = parseCodexWhamUsage({
      plan_type: 'plus',
      rate_limit: {
        allowed: true,
        primary_window: { used_percent: 42, limit_window_seconds: 18000, reset_at: 1799999999 },
        secondary_window: { used_percent: 11.5, limit_window_seconds: 604800, reset_at: 1799999999 },
      },
    })
    expect(q.plan).toBe('Plus')
    expect(q.windows).toHaveLength(2)
    expect(q.windows[0]).toMatchObject({ name: '5 hours', span: 18000, used: 42 })
    expect(q.windows[1]).toMatchObject({ name: '7 days', span: 604800, used: 11.5 })
    expect(q.windows[0].resetsAt).toBeTruthy()
  })

  test('parseClaudeOauthUsage maps 5h/7d plus weekly_scoped aside limits without duplicates', () => {
    const q = parseClaudeOauthUsage({
      five_hour: { utilization: 12.5, resets_at: '2026-12-20T10:00:00Z' },
      seven_day: { utilization: 33, resets_at: '2026-12-25T10:00:00Z' },
      seven_day_sonnet: { utilization: 20, resets_at: '2026-12-25T10:00:00Z' },
      limits: [{ kind: 'weekly_scoped', percent: 20, resets_at: '2026-12-25T10:00:00Z', scope: { model: { display_name: 'Sonnet' } } }],
    })
    expect(q.windows[0]).toMatchObject({ name: '5 hours', used: 12.5 })
    expect(q.windows[1]).toMatchObject({ name: '7 days', used: 33 })
    expect(q.windows.filter((w) => !w.aside)).toHaveLength(2)
  })
})
