import { describe, expect, test } from 'bun:test'
import { renderToString } from 'hono/jsx/dom/server'
import { BRAND_ICONS, matchBrandKey } from '../src/ui/brand-icons'
import { BrandIcon } from '../src/ui/components'
import { BRAND_CLIENT_JS } from '../src/ui/brand-client'

describe('lobe brand icons integration (@lobehub/icons)', () => {
  test('pre-rendered brand SVG strings are present and well-formed', () => {
    expect(Object.keys(BRAND_ICONS).length).toBeGreaterThanOrEqual(40)
    for (const [k, data] of Object.entries(BRAND_ICONS)) {
      expect(data.svg.startsWith('<svg')).toBe(true)
      expect(data.svg).toContain('viewBox')
      void k
    }
  })

  test('brand key matcher maps providers and model ids to icons', () => {
    expect(matchBrandKey('zhipu')).toBe('Zhipu')
    expect(matchBrandKey('glm-5.4')).toBe('Zhipu')
    expect(matchBrandKey('gpt-5.2')).toBe('OpenAI')
    expect(matchBrandKey('claude-sonnet-4-5')).toBe('Claude')
    expect(matchBrandKey('anthropic')).toBe('Anthropic')
    expect(matchBrandKey('deepseek-chat')).toBe('DeepSeek')
    expect(matchBrandKey('kimi-k2.5')).toBe('Kimi')
    expect(matchBrandKey('totally-unknown-brand')).toBeNull()
  })

  test('Hono JSX BrandIcon renders static SVG without React runtime', () => {
    const html = renderToString(<BrandIcon name="Zhipu" size={28} />)
    expect(html).toContain('<span class="lobe-icon"')
    expect(html).toContain('width:28px;height:28px')
    expect(html).toContain('<svg')
    // Unknown icon safely renders nothing
    expect(renderToString(<BrandIcon name="nonexistent-brand" />)).toBe('')
  })

  test('browser client icon helpers work with plain JS window', () => {
    const fakeWindow: any = {}
    new Function('window', BRAND_CLIENT_JS)(fakeWindow)
    const chipIcon = fakeWindow.brandIconHtml('glm-5.4', 14)
    expect(chipIcon).toContain('<svg')
    expect(chipIcon).toContain('width:14px;height:14px')
    expect(fakeWindow.brandTileHtml('deepseek', 32)).toContain('brand-tile')
    expect(fakeWindow.brandTileHtml('totally-unknown-xyz', 32)).toBeNull()
  })
})
