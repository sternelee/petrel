import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

const VIRTUAL_ID = 'virtual:petrel-plugins'
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID

interface ManifestEntry {
  spec: string
  off?: boolean
  options?: Record<string, unknown>
}

interface ResolvedSource {
  spec: string
  name: string
  shortName: string
  pkg: Record<string, unknown>
  manifestOptions?: Record<string, unknown>
  manifestOff?: boolean
  files: Partial<Record<'main' | 'middleware' | 'gateway' | 'hooks', string>>
  error?: string
}

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function pickExportTarget(val: unknown): string | null {
  if (typeof val === 'string') return val
  if (val && typeof val === 'object') {
    const o = val as Record<string, unknown>
    return pickExportTarget(o.import) || pickExportTarget(o.default) || pickExportTarget(o.node) || null
  }
  return null
}

function findPkgRootFromDir(dir: string, root: string): string | null {
  let cur = path.resolve(dir)
  const stop = path.resolve(root, '..')
  while (cur.startsWith(path.resolve(root, '..').split(path.sep).slice(0, -1).join(path.sep)) && cur !== stop) {
    const pj = path.join(cur, 'package.json')
    if (fs.existsSync(pj)) return cur
    const parent = path.dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return null
}

function resolvePackageRoot(spec: string, root: string): string | null {
  const searchRoots = [path.join(root, 'plugins'), root]
  for (const sr of searchRoots) {
    const direct = path.join(sr, 'node_modules', spec)
    if (fs.existsSync(path.join(direct, 'package.json'))) return direct
  }
  try {
    const req = createRequire(path.join(root, 'package.json'))
    let file = req.resolve(spec)
    for (let i = 0; i < 10 && file !== path.dirname(file); i++) {
      if (path.basename(file) === 'package.json') return path.dirname(file)
      const candidate = path.join(file, 'package.json')
      if (fs.existsSync(candidate) && path.basename(path.dirname(candidate)) !== 'node_modules') {
        const pkg = readJson(candidate)
        if (pkg?.name === spec || spec.startsWith(pkg?.name + '/')) return path.dirname(candidate)
      }
      file = path.dirname(file)
    }
  } catch {}
  return null
}

function resolveLocalDir(dir: string): Partial<Record<'main' | 'middleware' | 'gateway' | 'hooks', string>> {
  const files: ResolvedSource['files'] = {}
  const pkg = readJson(path.join(dir, 'package.json')) || {}
  const mag = { ...((pkg.magpie || {}) as Record<string, any>), ...((pkg.petrel || {}) as Record<string, any>) }
  if (mag.middleware) files.middleware = path.resolve(dir, String(mag.middleware))
  if (mag.gateway) files.gateway = path.resolve(dir, String(mag.gateway))
  if (mag.hooks) files.hooks = path.resolve(dir, String(mag.hooks))

  const exportsMap = pkg.exports as Record<string, unknown> | undefined
  const mainTarget =
    pickExportTarget(exportsMap?.['./server']) ||
    (typeof pkg.main === 'string' ? pkg.main : null) ||
    pickExportTarget(exportsMap?.['.'])
  if (mainTarget) files.main = path.resolve(dir, mainTarget)
  else {
    for (const cand of ['index.ts', 'index.tsx', 'index.js', 'index.mjs', 'index.cjs']) {
      const p = path.join(dir, cand)
      if (fs.existsSync(p)) { files.main = p; break }
    }
  }
  return files
}

function resolveSpec(spec: string, root: string, files: ResolvedSource['files']): { dir?: string; pkg?: Record<string, unknown>; error?: string } {
  const isPath = spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('file:') || spec.startsWith('~')
  const cleanSpec = spec.replace(/^file:/, '')
  if (cleanSpec.startsWith('github:')) {
    const repoPath = cleanSpec.slice('github:'.length).split('#')[0]
    const baseName = (repoPath.split('/').pop() || '').trim()
    const searchDirs = [path.join(root, 'node_modules'), path.join(root, 'plugins', 'node_modules')]
    for (const dir of searchDirs) {
      if (!fs.existsSync(dir)) continue
      const candidates = [baseName]
      // also scan packages whose package.json name matches baseName
      for (const entry of fs.readdirSync(dir)) {
        if (entry.startsWith('.')) continue
        if (entry.startsWith('@')) {
          for (const sub of fs.readdirSync(path.join(dir, entry))) {
            const pj = readJson(path.join(dir, entry, sub, 'package.json'))
            if (pj?.name === baseName) candidates.unshift(`${entry}/${sub}`)
          }
        } else {
          const pj = readJson(path.join(dir, entry, 'package.json'))
          if (pj?.name === baseName && !candidates.includes(entry)) candidates.push(entry)
        }
      }
      for (const rel of candidates) {
        const pkgDir = path.join(dir, rel)
        if (fs.existsSync(path.join(pkgDir, 'package.json'))) {
          Object.assign(files, resolveLocalDir(pkgDir))
          return { dir: pkgDir, pkg: readJson(path.join(pkgDir, 'package.json')) || {} }
        }
      }
    }
    return { error: `GitHub package '${cleanSpec}' not installed. Run "bun add ${cleanSpec}" first so it is locked in package.json and node_modules.` }
  }
  if (isPath) {
    const bases = [root, path.join(root, 'plugins')]
    let target = ''
    for (const b of bases) {
      const cand = path.resolve(b, cleanSpec)
      if (fs.existsSync(cand)) { target = cand; break }
    }
    if (!target) return { error: `Path not found: ${spec} (checked project root and plugins/)` }
    const stat = fs.statSync(target)
    if (stat.isDirectory()) {
      Object.assign(files, resolveLocalDir(target))
      return { dir: target, pkg: readJson(path.join(target, 'package.json')) || {} }
    }
    // Single file: classify by plugin filename convention
    const base = path.basename(target)
    if (base.includes('.middleware.')) files.middleware = target
    else if (base.includes('.gateway.')) files.gateway = target
    else if (base.includes('.hooks.')) files.hooks = target
    else files.main = target
    return { dir: path.dirname(target), pkg: {} }
  }

  // npm package name (optionally name@version)
  const lastAt = cleanSpec.lastIndexOf('@')
  const bareName = lastAt > 0 ? cleanSpec.slice(0, lastAt) : cleanSpec
  const pkgRoot = resolvePackageRoot(bareName, root)
  if (!pkgRoot) return { error: `Package not found: ${spec}. Install it with "bun add ${cleanSpec}" or add it to plugins/ directory.` }
  const pkg = readJson(path.join(pkgRoot, 'package.json')) || {}
  Object.assign(files, resolveLocalDir(pkgRoot))
  return { dir: pkgRoot, pkg }
}

export function discoverPluginSources(root = process.cwd()): ResolvedSource[] {
  const pluginsDir = path.join(root, 'plugins')
  fs.mkdirSync(pluginsDir, { recursive: true })
  const manifestFile = path.join(pluginsDir, 'plugins.json')
  if (!fs.existsSync(manifestFile)) {
    fs.writeFileSync(manifestFile, JSON.stringify({ plugins: [] }, null, 2) + '\n')
  }
  const manifest = readJson(manifestFile) || {}
  const entries: ManifestEntry[] = Array.isArray(manifest.plugins) ? manifest.plugins : []

  const found = new Map<string, ManifestEntry>()
  for (const e of entries) if (e && e.spec) found.set(e.spec, e)

  // Auto-discover packages/folders/files dropped into plugins/
  if (fs.existsSync(pluginsDir)) {
    for (const name of fs.readdirSync(pluginsDir)) {
      if (name.startsWith('.') || name === 'node_modules' || name === 'examples' || name === 'package.json' || name.endsWith('.json') || name.endsWith('.md')) continue
      const full = path.join(pluginsDir, name)
      const stat = fs.statSync(full)
      if (stat.isDirectory()) {
        const rel = `./${name}`
        if (!found.has(rel) && (fs.existsSync(path.join(full, 'package.json')) || fs.existsSync(path.join(full, 'index.js')) || fs.existsSync(path.join(full, 'index.ts')) || fs.existsSync(path.join(full, 'index.mjs')))) {
          found.set(rel, { spec: rel })
        }
      } else if (/\.(middleware|gateway|hooks)\.(mjs|js|ts|mts)$/.test(name)) {
        const rel = `./${name}`
        if (!found.has(rel)) found.set(rel, { spec: rel })
      }
    }
  }

  const sources: ResolvedSource[] = []
  const seenCanonical = new Set<string>()
  for (const entry of found.values()) {
    const files: ResolvedSource['files'] = {}
    const { dir, pkg = {}, error } = resolveSpec(entry.spec, root, files)
    let name = entry.spec
    let shortName = entry.spec.replace(/\.(middleware|gateway|hooks)\.(mjs|js|ts|mts)$/, '').replace(/^.*[\\/]/, '')
    if (pkg.name && typeof pkg.name === 'string') {
      name = pkg.name
      shortName = pkg.name.replace(/^@(magpie-community|petrel)\//, '').replace(/^@?[^/]+\//, '').replace(/^opencode-/, '').replace(/-auth$/, '').replace(/^middleware-/, '').replace(/^tools-/, '')
    }
    
    sources.push({
      spec: entry.spec,
      name,
      shortName,
      pkg,
      manifestOptions: entry.options,
      manifestOff: Boolean(entry.off),
      files: Object.fromEntries(Object.entries(files).filter(([, p]) => p && fs.existsSync(p))) as ResolvedSource['files'],
      error,
    })
    const canonical = Object.values(sources[sources.length - 1].files).map((f) => fs.realpathSync(f)).sort().join('|')
    if (canonical && seenCanonical.has(canonical)) sources.pop()
    else if (canonical) seenCanonical.add(canonical)
    void dir
  }
  return sources
}

export function petrelPluginsPlugin(): Plugin {
  let root = process.cwd()
  return {
    name: 'petrel-plugins',
    configResolved(cfg) {
      root = cfg.root
    },
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID
      return null
    },
    // Cloudflare Workers disallow crypto.randomUUID()/randomness in global scope (error 10021).
    // Some npm plugins create a per-process salt at module top-level (e.g. Factory's tool-names.mjs
    // `const SALT = crypto.randomUUID()`). Defer generation to first use inside a request handler.
    transform(code, id) {
      if (!id.includes('node_modules') || !id.endsWith('.mjs')) return null
      if (!/\bconst\s+\w+\s*=\s*crypto\.randomUUID\(\)/.test(code)) return null
      const next = code.replace(/\bconst\s+(\w+)\s*=\s*crypto\.randomUUID\(\)/g, (_m, v) =>
        `let ${v}__lazy; const ${v} = { [Symbol.toPrimitive]() { if (!${v}__lazy) ${v}__lazy = crypto.randomUUID(); return ${v}__lazy } }`)
      return next !== code ? { code: next, map: null } : null
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null
      const sources = discoverPluginSources(root)
      const importLines: string[] = []
      const meta = sources.map((s, i) => {
        const fileImports: Record<string, string> = {}
        let j = 0
        for (const [kind, file] of Object.entries(s.files)) {
          const varName = `__p${i}_${j++}`
          importLines.push(`import * as ${varName} from ${JSON.stringify(file)};`)
          fileImports[kind] = varName
        }
        const cleanPkg = {
          name: s.pkg.name || s.name,
          version: s.pkg.version || '0.0.0',
          description: s.pkg.description || '',
          petrel: { ...(s.pkg.magpie || {}), ...(s.pkg.petrel || {}) },
        }
        return {
          spec: s.spec,
          name: s.name,
          shortName: s.shortName,
          manifestOff: Boolean(s.manifestOff),
          manifestOptions: s.manifestOptions ?? null,
          error: s.error || null,
          pkg: cleanPkg,
          bindings: fileImports,
        }
      })
      const entriesCode = meta.map((m) => {
        const parts = Object.entries(m.bindings).map(([k, v]) => `${k}: ${v}`)
        return `{ spec: ${JSON.stringify(m.spec)}, name: ${JSON.stringify(m.name)}, shortName: ${JSON.stringify(m.shortName)}, manifestOff: ${m.manifestOff}, manifestOptions: ${JSON.stringify(m.manifestOptions)}, error: ${m.error ? JSON.stringify(m.error) : 'null'}, pkg: ${JSON.stringify(m.pkg)}, modules: { ${parts.join(', ')} } }`
      })
      return `${importLines.join('\n')}\nexport const pluginSources = [\n${entriesCode.join(',\n')}\n];\n`
    },
  }
}
