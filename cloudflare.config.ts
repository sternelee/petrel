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
      DB: bindings.d1({ id: '9df50d32-7daf-4159-ba39-c7040ebd8f42', name: 'petrel-db' }),
      KV: bindings.kv({ id: '353aa8f5767a4e798c670f66fa390f0a' }),
      ADMIN_TOKEN: bindings.secret(),
    }
  }
})
