// OpenCode v1 provider plugin example (magpie compatible).
const PROVIDER = 'acme'
const BASE = 'https://api.acme.example/v1'

export const AcmeAuthPlugin = async () => ({
  config: async (cfg) => {
    cfg.provider ??= {}
    cfg.provider[PROVIDER] ??= {
      name: 'Acme',
      npm: '@ai-sdk/openai-compatible',
      api: BASE,
      models: {
        'acme-coder': { name: 'Acme Coder', limit: { context: 200000, output: 32000 }, tool_call: true },
      },
    }
  },
  auth: {
    provider: PROVIDER,
    methods: [{ type: 'api', label: 'Acme API key', placeholder: 'acme-…' }],
    async loader(getAuth) {
      const auth = await getAuth()
      if (auth?.type !== 'api') return {}
      return {
        baseURL: BASE,
        async fetch(input, init) {
          const headers = new Headers(init?.headers)
          headers.set('authorization', `Bearer ${auth.key}`)
          headers.set('x-acme-client', 'opencode-acme-auth/0.1.0')
          return fetch(input, { ...init, headers })
        },
      }
    },
    async usage(getAuth) {
      const auth = await getAuth()
      const res = await fetch(`${BASE}/usage`, { headers: { authorization: `Bearer ${auth.key}` } })
      if (!res.ok) return { error: `Acme answered ${res.status}`, windows: [] }
      const u = await res.json()
      return { plan: u.plan, windows: [{ name: '5 hours', used: u.percent, resetsAt: u.resets_at, span: 18000 }] }
    },
  },
})

// Helper export is ignored as plugin function by convention? Non-async object exported on _internal is skipped by petrel.
export const _internal = { PROVIDER, BASE }
