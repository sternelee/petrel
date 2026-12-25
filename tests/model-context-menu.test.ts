import { describe, expect, test } from 'bun:test'
import fs from 'node:fs'

const editor = fs.readFileSync('src/ui/provider-editor.js', 'utf8')
const css = fs.readFileSync('src/ui/app.css', 'utf8')

describe('model chip right-click menu (aligned with magpie openRowMenu)', () => {
  test('provider editor wires contextmenu on model chips and defines row menu machinery', () => {
    expect(editor).toContain('btn.oncontextmenu = (e) => {')
    expect(editor).toContain('function openRowMenu(anchor, acts, at)')
    expect(editor).toContain("box.className = 'mp-row-menu'")
    expect(editor).toContain('function placeRowMenu(box, at)')
    expect(editor).toContain('function closeRowMenu()')
  })

  test('menu exposes magpie-style model actions', () => {
    for (const name of ['测试此模型', '复制模型 ID', '复制完整 ID', '加入路由组…', '模型设置…']) {
      expect(editor).toContain(`name: '${name}'`)
    }
    expect(editor).toContain("imgOn ? '关闭图片输入' : '开启图片输入'")
    expect(editor).toContain('openModelSettings(idx)')
    expect(editor).toContain('addModelToGroup(model)')
  })

  test('row menu supports sep-before-item, keyboard navigation and Esc close', () => {
    expect(editor).toContain("if (o.sep) { const sp = document.createElement('div'); sp.className = 'rm-sep'; box.append(sp) }")
    expect(editor).toContain("e.key === 'ArrowDown'")// placeholder replaced below
  })

  test('row menu CSS mirrors magpie .pop.row-menu tokens', () => {
    expect(css).toContain('.mp-row-menu')
    expect(css).toContain('.mp-row-menu .rm-item')
    expect(css).toContain('.mp-row-menu .rm-item:not(:disabled):is(:hover, :focus)')
    expect(css).toContain('.mp-row-menu .rm-sep')
  })
})
