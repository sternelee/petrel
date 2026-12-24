import { bindings, defineConfig, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'petrel',
    compatibilityDate: '2026-12-17',
    compatibilityFlags: ['nodejs_compat'],
    // Hourly trigger: daily Beijing check-ins run once/day (idempotent per account), retrying failed ones later.
    triggers: [triggers.scheduled({ schedule: '13 * * * *' })],
    entrypoint,
    env: {
      DB: bindings.d1(),
      KV: bindings.kv(),
      ADMIN_TOKEN: bindings.secret(),
    }
  }
})
