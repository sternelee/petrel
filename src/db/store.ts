import type {
  GatewayKeyRow,
  GroupRow,
  KeyRow,
  ModelInfo,
  ProviderRow,
  RedactSettings,
  UsageRow,
} from "../types";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'chat',
    base_url TEXT NOT NULL DEFAULT '', npm TEXT NOT NULL DEFAULT '@ai-sdk/openai-compatible',
    plugin_id TEXT, models_json TEXT NOT NULL DEFAULT '[]', headers_json TEXT NOT NULL DEFAULT '{}',
    options_json TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS provider_keys (
    id TEXT PRIMARY KEY, provider_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
    secret TEXT NOT NULL, auth_type TEXT NOT NULL DEFAULT 'api', enabled INTEGER NOT NULL DEFAULT 1,
    weight REAL NOT NULL DEFAULT 1, priority INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT NOT NULL DEFAULT '{}', cooldown_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_provider_keys_pid ON provider_keys(provider_id)`,
  `CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, models_json TEXT NOT NULL DEFAULT '[]',
    routing TEXT NOT NULL DEFAULT 'order', options_json TEXT NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS gateway_keys (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, token_prefix TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, models_json TEXT NOT NULL DEFAULT '[]', redact INTEGER NOT NULL DEFAULT 0,
    rate_limit_rpm INTEGER NOT NULL DEFAULT 0, quota_tokens INTEGER NOT NULL DEFAULT 0,
    used_tokens INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS usage_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, gateway_key_id TEXT NOT NULL DEFAULT '',
    provider_id TEXT NOT NULL DEFAULT '', key_id TEXT NOT NULL DEFAULT '', account_label TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '', requested_model TEXT NOT NULL DEFAULT '', protocol TEXT NOT NULL DEFAULT '',
    input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0, cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0, ms INTEGER NOT NULL DEFAULT 0, ttft_ms INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 200, error_type TEXT NOT NULL DEFAULT '', redacted INTEGER NOT NULL DEFAULT 0,
    stream INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage_logs(ts)`,
  `CREATE TABLE IF NOT EXISTS mcp_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_outbox_sid ON mcp_outbox(session_id, id)`,
];

let schemaReady = new WeakMap<D1Database, Promise<void>>();

export function ensureDb(db: D1Database): Promise<void> {
  let p = schemaReady.get(db);
  if (!p) {
    p = (async () => {
      await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    })().catch((e) => {
      schemaReady.delete(db);
      throw e;
    });
    schemaReady.set(db, p);
  }
  return p;
}

export function uid(prefix = ""): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return prefix ? `${prefix}-${hex}` : hex;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

// ---- Providers ----

export interface ProviderInput {
  id?: string;
  name?: string;
  kind?: ProviderRow["kind"];
  baseUrl?: string;
  base_url?: string;
  npm?: string;
  pluginId?: string;
  models?: ModelInfo[];
  headers?: Record<string, string>;
  options?: Record<string, unknown>;
  enabled?: boolean;
}

export async function listProviders(db: D1Database): Promise<ProviderRow[]> {
  await ensureDb(db);
  const { results } = await db
    .prepare(`SELECT * FROM providers ORDER BY created_at ASC`)
    .all<Record<string, unknown>>();
  return (results || []).map(rowToProvider);
}

function rowToProvider(r: Record<string, unknown>): ProviderRow {
  return {
    id: String(r.id),
    name: String(r.name),
    kind: (r.kind as ProviderRow["kind"]) || "chat",
    base_url: String(r.base_url || ""),
    npm: String(r.npm || "@ai-sdk/openai-compatible"),
    plugin_id: r.plugin_id ? String(r.plugin_id) : null,
    models: parseJson<ModelInfo[]>(r.models_json as string, []),
    headers: parseJson<Record<string, string>>(r.headers_json as string, {}),
    options: parseJson<Record<string, unknown>>(r.options_json as string, {}),
    enabled: Number(r.enabled) === 1,
    created_at: Number(r.created_at),
  };
}

export async function getProvider(
  db: D1Database,
  id: string,
): Promise<ProviderRow | null> {
  await ensureDb(db);
  const r = await db
    .prepare(`SELECT * FROM providers WHERE id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  return r ? rowToProvider(r) : null;
}

export async function upsertProvider(
  db: D1Database,
  input: ProviderInput,
  existing?: ProviderRow,
): Promise<ProviderRow> {
  await ensureDb(db);
  const id = input.id || existing?.id || uid("p").slice(0, 12);
  const row: ProviderRow = {
    id,
    name: input.name ?? existing?.name ?? id,
    kind: input.kind ?? existing?.kind ?? "chat",
    base_url: (
      input.baseUrl ??
      input.base_url ??
      existing?.base_url ??
      ""
    ).replace(/\/+$/, ""),
    npm: input.npm ?? existing?.npm ?? "@ai-sdk/openai-compatible",
    plugin_id: input.pluginId ?? existing?.plugin_id ?? null,
    models: input.models ?? existing?.models ?? [],
    headers: input.headers ?? existing?.headers ?? {},
    options: input.options ?? existing?.options ?? {},
    enabled: input.enabled ?? existing?.enabled ?? true,
    created_at: existing?.created_at ?? Date.now(),
  };
  await db
    .prepare(
      `INSERT INTO providers (id,name,kind,base_url,npm,plugin_id,models_json,headers_json,options_json,enabled,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, base_url=excluded.base_url,
       npm=excluded.npm, plugin_id=excluded.plugin_id, models_json=excluded.models_json,
       headers_json=excluded.headers_json, options_json=excluded.options_json, enabled=excluded.enabled`,
    )
    .bind(
      row.id,
      row.name,
      row.kind,
      row.base_url,
      row.npm,
      row.plugin_id,
      JSON.stringify(row.models),
      JSON.stringify(row.headers),
      JSON.stringify(row.options),
      row.enabled ? 1 : 0,
      row.created_at,
    )
    .run();
  return row;
}

export async function deleteProvider(
  db: D1Database,
  id: string,
): Promise<void> {
  await ensureDb(db);
  await db.batch([
    db.prepare(`DELETE FROM providers WHERE id = ?`).bind(id),
    db.prepare(`DELETE FROM provider_keys WHERE provider_id = ?`).bind(id),
  ]);
}

// ---- Provider keys / accounts ----

export interface KeyInput {
  id?: string;
  label?: string;
  key?: string;
  secret?: string;
  authType?: KeyRow["auth_type"];
  enabled?: boolean;
  weight?: number;
  priority?: number;
  metadata?: Record<string, unknown>;
}

export async function listKeys(
  db: D1Database,
  providerId?: string,
): Promise<KeyRow[]> {
  await ensureDb(db);
  const stmt = providerId
    ? db
        .prepare(
          `SELECT * FROM provider_keys WHERE provider_id = ? ORDER BY priority DESC, created_at ASC`,
        )
        .bind(providerId)
    : db.prepare(
        `SELECT * FROM provider_keys ORDER BY priority DESC, created_at ASC`,
      );
  const { results } = await stmt.all<Record<string, unknown>>();
  return (results || []).map(rowToKey);
}

function rowToKey(r: Record<string, unknown>): KeyRow {
  return {
    id: String(r.id),
    provider_id: String(r.provider_id),
    label: String(r.label || ""),
    secret: String(r.secret),
    auth_type: (r.auth_type as KeyRow["auth_type"]) || "api",
    enabled: Number(r.enabled) === 1,
    weight: Number(r.weight ?? 1),
    priority: Number(r.priority ?? 0),
    metadata: parseJson<Record<string, unknown>>(r.metadata_json as string, {}),
    cooldown_until: Number(r.cooldown_until || 0),
    created_at: Number(r.created_at),
  };
}

export async function addKey(
  db: D1Database,
  providerId: string,
  input: KeyInput,
  secretOverride?: string,
): Promise<KeyRow> {
  await ensureDb(db);
  const secret = secretOverride ?? input.key ?? input.secret ?? "";
  const id = input.id || uid("k").slice(0, 12);
  const row: KeyRow = {
    id,
    provider_id: providerId,
    label: input.label || `${providerId} key`,
    secret,
    auth_type: input.authType || "api",
    enabled: input.enabled ?? true,
    weight: input.weight ?? 1,
    priority: input.priority ?? 0,
    metadata: input.metadata ?? {},
    cooldown_until: 0,
    created_at: Date.now(),
  };
  await db
    .prepare(
      `INSERT INTO provider_keys (id,provider_id,label,secret,auth_type,enabled,weight,priority,metadata_json,cooldown_until,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      row.id,
      row.provider_id,
      row.label,
      row.secret,
      row.auth_type,
      row.enabled ? 1 : 0,
      row.weight,
      row.priority,
      JSON.stringify(row.metadata),
      0,
      row.created_at,
    )
    .run();
  return row;
}

export async function updateKey(
  db: D1Database,
  id: string,
  patch: Partial<KeyInput> & { cooldownUntil?: number },
): Promise<void> {
  await ensureDb(db);
  const cur = await db
    .prepare(`SELECT * FROM provider_keys WHERE id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  if (!cur) return;
  const k = rowToKey(cur);
  const secret = patch.secret ?? patch.key ?? k.secret;
  const cooldown = patch.cooldownUntil ?? k.cooldown_until;
  await db
    .prepare(
      `UPDATE provider_keys SET label=?, secret=?, enabled=?, weight=?, priority=?, metadata_json=?, cooldown_until=? WHERE id=?`,
    )
    .bind(
      patch.label ?? k.label,
      secret,
      (patch.enabled ?? k.enabled) ? 1 : 0,
      patch.weight ?? k.weight,
      patch.priority ?? k.priority,
      JSON.stringify(patch.metadata ?? k.metadata),
      cooldown,
      id,
    )
    .run();
}

export async function deleteKey(db: D1Database, id: string): Promise<void> {
  await ensureDb(db);
  await db.prepare(`DELETE FROM provider_keys WHERE id = ?`).bind(id).run();
}

// ---- Groups ----

export async function listGroups(db: D1Database): Promise<GroupRow[]> {
  await ensureDb(db);
  const { results } = await db
    .prepare(`SELECT * FROM groups ORDER BY created_at ASC`)
    .all<Record<string, unknown>>();
  return (results || []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    models: parseJson<string[]>(r.models_json as string, []),
    routing: String(r.routing ?? ""),
    options: parseJson<Record<string, unknown>>(r.options_json as string, {}),
    enabled: Number(r.enabled) === 1,
    created_at: Number(r.created_at),
  }));
}

export async function saveGroup(
  db: D1Database,
  g: Partial<GroupRow> & { id: string },
): Promise<void> {
  await ensureDb(db);
  const groups = await listGroups(db);
  const old = groups.find((x) => x.id === g.id);
  await db
    .prepare(
      `INSERT INTO groups (id,name,models_json,routing,options_json,enabled,created_at) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, models_json=excluded.models_json, routing=excluded.routing,
       options_json=excluded.options_json, enabled=excluded.enabled`,
    )
    .bind(
      g.id,
      g.name ?? old?.name ?? g.id,
      JSON.stringify(g.models ?? old?.models ?? []),
      g.routing ?? old?.routing ?? '',
      JSON.stringify(g.options ?? old?.options ?? {}),
      (g.enabled ?? old?.enabled ?? true) ? 1 : 0,
      old?.created_at ?? Date.now(),
    )
    .run();
}

export async function deleteGroup(db: D1Database, id: string): Promise<void> {
  await ensureDb(db);
  await db.prepare(`DELETE FROM groups WHERE id = ?`).bind(id).run();
}

// ---- Gateway keys ----

export async function listGatewayKeys(
  db: D1Database,
): Promise<GatewayKeyRow[]> {
  await ensureDb(db);
  const { results } = await db
    .prepare(`SELECT * FROM gateway_keys ORDER BY created_at ASC`)
    .all<Record<string, unknown>>();
  return (results || []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    token_hash: String(r.token_hash),
    token_prefix: String(r.token_prefix),
    enabled: Number(r.enabled) === 1,
    models: parseJson<string[]>(r.models_json as string, []),
    redact: Number(r.redact) === 1,
    rate_limit_rpm: Number(r.rate_limit_rpm || 0),
    quota_tokens: Number(r.quota_tokens || 0),
    used_tokens: Number(r.used_tokens || 0),
    created_at: Number(r.created_at),
  }));
}

export async function createGatewayKey(
  db: D1Database,
  input: {
    name?: string;
    models?: string[];
    redact?: boolean;
    rateLimitRpm?: number;
    quotaTokens?: number;
  },
): Promise<GatewayKeyRow> {
  await ensureDb(db);
  const token = `ptl_${crypto.getRandomValues(new Uint8Array(18)).reduce((s, b) => s + b.toString(16).padStart(2, "0"), "")}`;
  const row: GatewayKeyRow = {
    id: uid("gk").slice(0, 12),
    name: input.name || "gateway key",
    token_hash: await sha256Hex(token),
    token_prefix: token.slice(0, 10) + "…",
    enabled: true,
    models: input.models ?? [],
    redact: Boolean(input.redact),
    rate_limit_rpm: input.rateLimitRpm ?? 0,
    quota_tokens: input.quotaTokens ?? 0,
    used_tokens: 0,
    created_at: Date.now(),
    key: token,
  };
  await db
    .prepare(
      `INSERT INTO gateway_keys (id,name,token_hash,token_prefix,enabled,models_json,redact,rate_limit_rpm,quota_tokens,used_tokens,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      row.id,
      row.name,
      row.token_hash,
      row.token_prefix,
      1,
      JSON.stringify(row.models),
      row.redact ? 1 : 0,
      row.rate_limit_rpm,
      row.quota_tokens,
      0,
      row.created_at,
    )
    .run();
  return row;
}

export async function updateGatewayKey(
  db: D1Database,
  id: string,
  patch: {
    name?: string;
    enabled?: boolean;
    models?: string[];
    redact?: boolean;
    rateLimitRpm?: number;
    quotaTokens?: number;
  },
): Promise<void> {
  await ensureDb(db);
  const all = await listGatewayKeys(db);
  const old = all.find((k) => k.id === id);
  if (!old) return;
  await db
    .prepare(
      `UPDATE gateway_keys SET name=?, enabled=?, models_json=?, redact=?, rate_limit_rpm=?, quota_tokens=? WHERE id=?`,
    )
    .bind(
      patch.name ?? old.name,
      (patch.enabled ?? old.enabled) ? 1 : 0,
      JSON.stringify(patch.models ?? old.models),
      (patch.redact ?? old.redact) ? 1 : 0,
      patch.rateLimitRpm ?? old.rate_limit_rpm,
      patch.quotaTokens ?? old.quota_tokens,
      id,
    )
    .run();
}

export async function deleteGatewayKey(
  db: D1Database,
  id: string,
): Promise<void> {
  await ensureDb(db);
  await db.prepare(`DELETE FROM gateway_keys WHERE id = ?`).bind(id).run();
}

export async function bumpGatewayKeyUsage(
  db: D1Database,
  id: string,
  tokens: number,
): Promise<void> {
  if (!id || tokens <= 0) return;
  await db
    .prepare(
      `UPDATE gateway_keys SET used_tokens = used_tokens + ? WHERE id = ?`,
    )
    .bind(Math.floor(tokens), id)
    .run();
}

// ---- Settings ----

export async function getSetting<T>(
  db: D1Database,
  key: string,
  fallback: T,
): Promise<T> {
  await ensureDb(db);
  const r = await db
    .prepare(`SELECT value_json FROM settings WHERE key = ?`)
    .bind(key)
    .first<{ value_json: string }>();
  return parseJson<T>(r?.value_json, fallback);
}

export async function putSetting(
  db: D1Database,
  key: string,
  value: unknown,
): Promise<void> {
  await ensureDb(db);
  await db
    .prepare(
      `INSERT INTO settings (key,value_json,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
    )
    .bind(key, JSON.stringify(value), Date.now())
    .run();
}

export const DEFAULT_REDACT_SETTINGS: RedactSettings = {
  enabled: false,
  secrets: true,
  personal: false,
  words: [],
  allow: [],
  rules: [],
};

// ---- Usage ----

export async function insertUsage(db: D1Database, u: UsageRow): Promise<void> {
  await ensureDb(db);
  await db
    .prepare(
      `INSERT INTO usage_logs (ts,gateway_key_id,provider_id,key_id,account_label,model,requested_model,protocol,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cost,ms,ttft_ms,status,error_type,redacted,stream)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      u.ts,
      u.gateway_key_id,
      u.provider_id,
      u.key_id,
      u.account_label,
      u.model,
      u.requested_model,
      u.protocol,
      u.input_tokens,
      u.output_tokens,
      u.cache_read_tokens,
      u.cache_write_tokens,
      u.cost,
      u.ms,
      u.ttft_ms,
      u.status,
      u.error_type,
      u.redacted,
      u.stream,
    )
    .run();
}

export async function usageSummary(
  db: D1Database,
  sinceMs: number,
): Promise<Record<string, unknown>> {
  await ensureDb(db);
  const totals = await db
    .prepare(
      `SELECT COUNT(*) AS calls, COALESCE(SUM(input_tokens),0) AS input_tokens, COALESCE(SUM(output_tokens),0) AS output_tokens,
       COALESCE(SUM(cache_read_tokens),0) AS cache_read_tokens, COALESCE(SUM(cost),0) AS cost,
       COALESCE(SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END),0) AS errors, COALESCE(AVG(ms),0) AS avg_ms
     FROM usage_logs WHERE ts >= ?`,
    )
    .bind(sinceMs)
    .first<Record<string, unknown>>();
  const { results: byModel } = await db
    .prepare(
      `SELECT model, provider_id, COUNT(*) AS calls, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cost) AS cost, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors
     FROM usage_logs WHERE ts >= ? GROUP BY model, provider_id ORDER BY calls DESC LIMIT 20`,
    )
    .bind(sinceMs)
    .all();
  const { results: byProvider } = await db
    .prepare(
      `SELECT provider_id, COUNT(*) AS calls, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, SUM(cost) AS cost, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors
     FROM usage_logs WHERE ts >= ? GROUP BY provider_id ORDER BY calls DESC LIMIT 30`,
    )
    .bind(sinceMs)
    .all();
  const { results: byKey } = await db
    .prepare(
      `SELECT gateway_key_id, COUNT(*) AS calls, SUM(input_tokens + output_tokens) AS tokens, SUM(cost) AS cost
     FROM usage_logs WHERE ts >= ? GROUP BY gateway_key_id ORDER BY calls DESC LIMIT 30`,
    )
    .bind(sinceMs)
    .all();
  return { period_start: sinceMs, ...(totals || {}), models: byModel || [], byProvider: byProvider || [], byKey: byKey || [] };
}

export async function usageRecent(
  db: D1Database,
  limit = 100,
  providerId?: string,
  sinceMs?: number,
): Promise<Record<string, unknown>[]> {
  await ensureDb(db);
  const conds: string[] = [];
  const binds: (string | number)[] = [];
  if (providerId) { conds.push('provider_id = ?'); binds.push(providerId); }
  if (sinceMs) { conds.push('ts >= ?'); binds.push(sinceMs); }
  const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
  binds.push(Math.min(limit, 1000));
  const { results } = await db.prepare(`SELECT * FROM usage_logs${where} ORDER BY ts DESC LIMIT ?`).bind(...binds).all<Record<string, unknown>>();
  return results || [];
}
