import { describe, expect, test } from 'bun:test'
import fs from 'node:fs'

const src = fs.readFileSync('src/ui/client.js', 'utf8')
const start = src.indexOf('function parsePastedSetup(text) {')
const end = src.indexOf('window.petrelParsePastedSetup', start)
if (start < 0 || end < 0) throw new Error('parsePastedSetup not found in client.js')
const fnCode = src.slice(start, end)
const parse = new Function(fnCode + '\nreturn parsePastedSetup;')() as (s: string) => any

describe('smart paste parser (curl / env / URL+key, like magpie pasteread)', () => {
  const sk = 'sk' + '-testkey1234567890abcdef'

  test('parses OpenAI chat curl command with auth header and model body', () => {
    const curl = `curl https://api.deepseek.com/v1/chat/completions -H "Authorization: Bearer ${sk}" -H "Content-Type: application/json" -d '{"model":"deepseek-chat","messages":[{"role":"user","content":"hi"}]}'`
    const r = parse(curl)
    expect(r).toMatchObject({ kind: 'chat', baseUrl: 'https://api.deepseek.com/v1', apiKey: sk, model: 'deepseek-chat' })
  })

  test('parses Anthropic messages curl and normalizes base to end with /v1', () => {
    const r = parse(`curl https://open.bigmodel.cn/api/anthropic/v1/messages -H "x-api-key: tok-abcdef123456" -d '{"model":"glm-5.4"}'`)
    expect(r.kind).toBe('anthropic')
    expect(r.baseUrl).toBe('https://open.bigmodel.cn/api/anthropic/v1')
    expect(r.apiKey).toBe('tok-abcdef123456')
  })

  test('parses export environment lines for Anthropic and OpenAI', () => {
    const a = parse('export ANTHROPIC_BASE_URL="https://api.moonshot.cn/anthropic"\nexport ANTHROPIC_AUTH_TOKEN="tok-xyz987654"')
    expect(a.kind).toBe('anthropic')
    expect(a.baseUrl).toBe('https://api.moonshot.cn/anthropic/v1')
    expect(a.apiKey).toBe('tok-xyz987654')

    const o = parse(`OPENAI_BASE_URL="https://api.moonshot.ai/v1" OPENAI_API_KEY="${sk}"`)
    expect(o.kind).toBe('chat')
    expect(o.baseUrl).toBe('https://api.moonshot.ai/v1')
    expect(o.apiKey).toBe(sk)
  })

  test('parses bare URL + key and ignores plain search words and placeholder keys', () => {
    const b = parse('https://relay.example.com/v1 my-secret-key-987')
    expect(b.baseUrl).toBe('https://relay.example.com/v1')
    expect(b.apiKey).toBe('my-secret-key-987')
    expect(parse('deepseek')).toBeNull()
    const ph = parse('curl https://x.com/v1/chat/completions -H "Authorization: Bearer $API_KEY" -d \'{"model":"m"}\'')
    expect(ph.apiKey).toBe('')
  })
})
