import { Hono } from "hono";
import type { Context } from "hono";
import {
  addKey,
  createGatewayKey,
  deleteGatewayKey,
  deleteGroup,
  deleteKey,
  deleteProvider,
  getSetting,
  listGatewayKeys,
  listGroups,
  listKeys,
  listProviders,
  saveGroup,
  updateGatewayKey,
  updateKey,
  upsertProvider,
  usageRecent,
  usageSummary,
  DEFAULT_REDACT_SETTINGS,
  putSetting,
} from "../db/store";
import { PROVIDER_PRESETS } from "../providers-presets";
import { BRAND_ICONS } from "../ui/brand-icons";
import {
  OAUTH_PROVIDER_INFO,
  buildClaudeAuthUrl,
  buildCodexAuthUrl,
  exchangeClaudeCode,
  exchangeCodexCode,
  fetchSubscriptionQuota,
  isSubscriptionProvider,
  makePkce,
  parsePastedCode,
  parseStoredSecret,
  pollCodexDeviceOnce,
  saveOAuthAccountToDb,
  startCodexDeviceAuth,
} from "../models/subscription-oauth";
import {
  getPluginControl,
  getPluginRuntime,
  collectPluginQuotas,
  parseStoredAuth,
  savePluginControl,
  type PluginControlMap,
  getFreshPluginAuth,
  makeScopedClient,
} from "../plugins/runtime";
import { Masker } from "../gateway/redact";
import {
  getCheckinSettings,
  runAccountCheckin,
  runScheduledCheckins,
  saveCheckinSettings,
} from "../checkin";
import { handleGatewayRequest } from "../gateway/executor";
import { buildObjectSchema } from "../mcp/server";
import { enrichModels } from "../models/catalog";
import { fetchModelsForProvider } from "../models/fetch-models";
import { fetchProviderPlanQuota, planQuotaSourceFor } from "../models/plan-quota";
import { AFFINITY_OPTIONS, GROUP_STRATEGIES, normalizeRouting, strategyMeta } from "../gateway/group-routing";
import { matchesGroupPattern } from "../gateway/router";
import { resolveCandidates, effectiveProviders } from "../gateway/router";
import type { GroupRow, ModelInfo, RedactSettings } from "../types";

type AnyObj = Record<string, any>;

const pendingLogins = new Map<
  string,
  {
    cb: (code: string, opts?: { signal?: AbortSignal }) => Promise<AnyObj>;
    provider: string;
    expires: number;
  }
>();

export const adminApp = new Hono<{ Bindings: Env }>();

// Admin auth middleware: Bearer ADMIN_TOKEN required (local dev .dev.vars sets petrel-admin).
adminApp.use("*", async (c, next) => {
  const expected = c.env.ADMIN_TOKEN || "petrel-admin";
  const h = c.req.header("authorization") || "";
  const token = h.toLowerCase().startsWith("bearer ")
    ? h.slice(7).trim()
    : c.req.header("x-admin-token") || "";
  if (token !== expected)
    return c.json(
      {
        error: {
          message: "Unauthorized: supply Authorization: Bearer <ADMIN_TOKEN>",
        },
      },
      401,
    );
  return next();
});

adminApp.get("/overview", async (c) => {
  const db = c.env.DB;
  const [providers, keys, groups, gkeys, usage] = await Promise.all([
    listProviders(db),
    listKeys(db),
    listGroups(db),
    listGatewayKeys(db),
    usageSummary(db, Date.now() - 24 * 3600 * 1000),
  ]);
  const rt = await getPluginRuntime(db);
  return c.json({
    providers: providers.length,
    providerKeys: keys.length,
    groups: groups.length,
    gatewayKeys: gkeys.length,
    pluginProviders: rt.sourcesStatus
      .filter((s) => !s.off)
      .flatMap((s) => s.providers),
    strategies: [
      "order",
      "round-robin",
      "random",
      "weight",
      "least-tokens",
      ...Object.keys(rt.strategies),
    ],
    usage24h: usage,
  });
});

// ---- Providers ----

adminApp.get("/providers/presets", (c) => c.json(PROVIDER_PRESETS));

adminApp.get("/providers", async (c) => {
  const db = c.env.DB;
  const rt = await getPluginRuntime(db);
  const { all } = await effectiveProviders(db, rt);
  const keys = await listKeys(db);
  return c.json(
    all.map((p) => ({
      ...p,
      icon: p.options?.oauth === "codex" ? brandSvgUrl("OpenAI") : p.options?.oauth === "claude" ? brandSvgUrl("Claude") : (p as AnyObj).icon,
      oauthKind: p.options?.oauth || undefined,
      models: enrichModels(p.models),
      keysCount: keys.filter((k) => k.provider_id === p.id).length,
    })),
  );
});

const brandSvgUrl = (key: "OpenAI" | "Claude") => {
  const svg = BRAND_ICONS[key]?.svg;
  return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : undefined;
};

// ---- Subscription OAuth (ChatGPT Codex & Claude Pro/Max) ----
const oauthFlowKey = (id: string) => `oauth_flow:${id}`;
const validOAuthKind = (k: unknown): k is "codex" | "claude" => k === "codex" || k === "claude";
const cleanProviderId = (s: unknown, fallback: string) => {
  const v = String(s || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/^-+|-+$/g, "");
  return v || fallback;
};

adminApp.get("/oauth/presets", async (c) => {
  const rows = (await listProviders(c.env.DB)).filter(isSubscriptionProvider);
  return c.json({ presets: OAUTH_PROVIDER_INFO, providers: rows.map((p) => ({ id: p.id, name: p.name, oauthKind: p.options?.oauth })) });
});

adminApp.post("/oauth/start", async (c) => {
  const body = await c.req.json().catch(() => ({})) as AnyObj;
  const kind = validOAuthKind(body.kind) ? body.kind : null;
  if (!kind) return c.json({ error: "无效的订阅类型" }, 400);
  const method = body.method === "device" ? "device" : "browser";
  if (kind === "claude" && method === "device") return c.json({ error: "Claude 订阅请使用浏览器授权登录" }, 400);
  const providerId = cleanProviderId(body.providerId, kind === "codex" ? "chatgpt" : "claude");
  const pkce = await makePkce();
  const loginId = crypto.randomUUID();
  const flow: AnyObj = {
    kind, method, providerId, verifier: pkce.verifier, state: pkce.state,
    redirectUri: kind === "codex" ? (method === "device" ? "https://auth.openai.com/deviceauth/callback" : "http://localhost:1455/auth/callback") : "https://platform.claude.com/oauth/code/callback",
    createdAt: Date.now(), expiresAt: Date.now() + 15 * 60 * 1000,
  };
  if (method === "device") {
    try {
      const d = await startCodexDeviceAuth();
      flow.deviceAuthId = d.deviceAuthId;
      flow.userCode = d.userCode;
      flow.intervalSec = d.intervalSec;
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
    await putSetting(c.env.DB, oauthFlowKey(loginId), flow);
    return c.json({
      loginId, method: "device", providerId, url: "https://auth.openai.com/codex/device", userCode: flow.userCode,
      intervalSec: Math.max(3, flow.intervalSec || 5), expiresInSec: 900,
      instructions: "点击按钮打开 ChatGPT 官方设备授权页，登录后输入下方验证码并确认授权。本窗口会自动检测完成。",
    });
  }
  await putSetting(c.env.DB, oauthFlowKey(loginId), flow);
  const url = kind === "codex" ? buildCodexAuthUrl(pkce.challenge, pkce.state) : buildClaudeAuthUrl(pkce.challenge, pkce.state);
  return c.json({
    loginId, method: "browser", providerId, url, expiresInSec: 900,
    instructions: kind === "codex"
      ? "登录完成后浏览器会跳转到 http://localhost:1455/...（本机无本地服务时页面打不开属正常），请直接复制浏览器地址栏里的完整 URL 粘贴到下方。"
      : "登录完成后页面会显示一串授权码（通常为 code#state 格式），复制粘贴到下方即可，也可以粘贴完整回调地址。",
  });
});

async function loadValidFlow(db: D1Database, loginId: string) {
  const id = String(loginId || "").trim();
  if (!id) throw new Error("缺少 loginId");
  const flow = await getSetting<AnyObj>(db, oauthFlowKey(id), {} as AnyObj);
  if (!flow || !flow.expiresAt) throw new Error("登录会话不存在或已结束，请重新发起登录");
  if (Date.now() > Number(flow.expiresAt)) {
    await db.prepare("DELETE FROM settings WHERE key=?").bind(oauthFlowKey(id)).run();
    throw new Error("登录会话已过期（15 分钟），请重新发起登录");
  }
  return flow;
}

const finishOAuthFlow = async (db: D1Database, loginId: string, flow: AnyObj, tokens: any) => {
  const saved = await saveOAuthAccountToDb(db, flow.providerId, flow.kind, tokens);
  await db.prepare("DELETE FROM settings WHERE key=?").bind(oauthFlowKey(loginId)).run();
  return saved;
};

adminApp.post("/oauth/complete", async (c) => {
  const body = await c.req.json().catch(() => ({})) as AnyObj;
  let flow: AnyObj;
  try { flow = await loadValidFlow(c.env.DB, body.loginId) }
  catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, 400) }
  try {
    const { code, state } = parsePastedCode(String(body.input || ""), flow.state);
    const tokens = flow.kind === "codex"
      ? await exchangeCodexCode(code, flow.verifier, flow.redirectUri)
      : await exchangeClaudeCode(code, state, flow.verifier);
    const saved = await finishOAuthFlow(c.env.DB, body.loginId, flow, tokens);
    return c.json({ ok: true, status: "done", ...saved });
  } catch (e) {
    return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

adminApp.post("/oauth/poll", async (c) => {
  const body = await c.req.json().catch(() => ({})) as AnyObj;
  let flow: AnyObj;
  try { flow = await loadValidFlow(c.env.DB, body.loginId) }
  catch (e) { return c.json({ status: "failed", error: e instanceof Error ? e.message : String(e) }) }
  if (flow.method !== "device" || !flow.deviceAuthId) return c.json({ status: "failed", error: "该会话不是设备码登录" });
  try {
    const r = await pollCodexDeviceOnce(flow.deviceAuthId, flow.userCode);
    if (r.status === "pending") return c.json({ status: "pending" });
    if (r.status === "error" || !r.auth) return c.json({ status: "failed", error: r.error || "授权失败" });
    const saved = await finishOAuthFlow(c.env.DB, body.loginId, flow, r.auth);
    return c.json({ status: "done", ok: true, ...saved });
  } catch (e) {
    return c.json({ status: "failed", error: e instanceof Error ? e.message : String(e) });
  }
});

adminApp.post("/providers", async (c) => {
  const db = c.env.DB;
  const body = await c.req.json().catch(() => ({})) as AnyObj;
  const preset = body.preset ? PROVIDER_PRESETS.find((p) => p.id === body.preset) : undefined;
  const region = preset && body.regionId ? preset.regions?.find((r) => r.id === body.regionId) : undefined;
  const id = body.id || preset?.id;
  if (!id) return c.json({ error: { message: "Provider id is required" } }, 400);

  const kind = body.kind ?? region?.kind ?? preset?.kind ?? "chat";
  const baseUrl = (body.baseUrl ?? body.base_url ?? region?.baseUrl ?? preset?.baseUrl ?? "") as string;
  const npm = body.npm ?? region?.npm ?? preset?.npm ?? "@ai-sdk/openai-compatible";
  const models = body.models ?? (region && region.models.length ? region.models : preset?.models ?? []);

  const presetOptions: AnyObj = {};
  if (preset) {
    presetOptions.presetId = preset.id;
    presetOptions.endpoints = region?.endpoints || preset.endpoints || {};
    presetOptions.anthropicUrl = region?.anthropicUrl || preset.anthropicUrl;
    presetOptions.fetchModels = !preset.noList;
    if (preset.only) presetOptions.only = preset.only;
    if (preset.noList) presetOptions.noList = true;
    if (region) {
      presetOptions.regionId = region.id;
      presetOptions.planMode = /coding|plan/i.test(region.id + " " + region.name) ? "coding" : "payg";
    }
  }

  const row = await upsertProvider(db, {
    id,
    name: body.name ?? (preset?.fullName || preset?.name) ?? id,
    kind,
    baseUrl,
    npm,
    models,
    headers: body.headers,
    options: { ...presetOptions, ...(body.options || {}) },
    enabled: body.enabled,
  });

  if (body.apiKey || body.key) {
    await addKey(db, row.id, { label: body.label || `${row.name} key`, key: body.apiKey || body.key });
  } else if (preset?.noKey) {
    // Local NoKey servers route through a dummy bearer key row so seats resolve.
    await addKey(db, row.id, { label: "本地服务（免密钥）", key: "local" });
  }

  let fetchResult: AnyObj | undefined;
  let fetchError: string | undefined;
  // Auto-fetch model list for presets without a static model list (or when asked) right after creation.
  const shouldAutoFetch = preset && !preset.noList && (body.autoFetch === true || (!models.length && Boolean(body.apiKey || body.key || preset.noKey)));
  if (shouldAutoFetch && !(row.kind === "plugin")) {
    try {
      fetchResult = await fetchModelsForProvider(db, row);
    } catch (e) {
      fetchError = e instanceof Error ? e.message : String(e);
    }
  }
  return c.json({ ...row, ...(fetchResult ? { fetchedCount: fetchResult.fetchedCount, models: fetchResult.models } : {}), ...(fetchError ? { fetchError } : {}) }, 201);
});

adminApp.put("/providers/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const existing = (await listProviders(db)).find((p) => p.id === id);
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const row = await upsertProvider(
    db,
    {
      id,
      name: body.name ?? existing?.name ?? id,
      kind: body.kind ?? existing?.kind ?? "chat",
      baseUrl: body.baseUrl ?? body.base_url ?? existing?.base_url ?? "",
      npm: body.npm ?? existing?.npm,
    pluginId: body.pluginId ?? existing?.plugin_id ?? (body.kind === "plugin" ? id : undefined),
      models: body.models ?? existing?.models,
      headers: body.headers ?? existing?.headers,
      options: body.options ?? existing?.options,
      enabled: body.enabled ?? existing?.enabled,
    },
    existing || undefined,
  );
  if (body.apiKey || body.key) {
    const keys = await listKeys(db, id);
    if (keys.length)
      await updateKey(db, keys[0].id, { secret: body.apiKey || body.key });
    else
      await addKey(db, id, {
        label: `${row.name} key`,
        key: body.apiKey || body.key,
      });
  }
  return c.json(row);
});

adminApp.delete("/providers/:id", async (c) => {
  await deleteProvider(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

adminApp.post("/providers/:id/fetch-models", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const rt = await getPluginRuntime(db);
  const { all: effectiveAll } = await effectiveProviders(db, rt);
  const p = effectiveAll.find((x) => x.id === id);
  if (!p) return c.json({ error: { message: `Provider ${id} not found` } }, 404);
  const body = await c.req.json().catch(() => ({})) as AnyObj;
  try {
    const r = await fetchModelsForProvider(db, p, { keyId: body.keyId, apiKey: body.apiKey });
    return c.json(r);
  } catch (e) {
    return c.json({ error: { message: e instanceof Error ? e.message : String(e) } }, 502);
  }
});

adminApp.post("/providers/:id/test", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const providers = await effectiveProviders(db, await getPluginRuntime(db));
  const p = providers.all.find((x) => x.id === id);
  if (!p)
    return c.json({ error: { message: `Provider ${id} not found` } }, 404);
  const modelId = body.model || p.models[0]?.id;
  if (!modelId)
    return c.json({ error: { message: "No model available to test" } }, 400);
  const rawModel = String(body.model || modelId);
  const model = rawModel.startsWith(id + "/") ? rawModel : `${id}/${rawModel}`;
  const started = Date.now();
  const res = await handleGatewayRequest({
    protocol: "chat",
    body: {
      model,
      messages: [{ role: "user", content: body.prompt || "ping" }],
      max_tokens: body.maxTokens || 128,
      stream: false,
    },
    env: c.env,
    headers: new Headers({
      authorization: `Bearer ${c.env.ADMIN_TOKEN || "petrel"}`,
      "content-type": "application/json",
    }),
    url: new URL(c.req.url),
    path: "/v1/chat/completions",
    executionCtx: safeExecCtx(c),
  });
  const json = await res.json().catch(() => ({}));
  return c.json(
    {
      ok: res.ok,
      status: res.status,
      ms: Date.now() - started,
      model,
      response: json,
    },
    res.ok ? 200 : 200,
  );
});

// Keys of a provider
adminApp.get("/providers/:id/keys", async (c) => {
  const keys = await listKeys(c.env.DB, c.req.param("id"));
  return c.json(keys.map(publicKeyRow));
});

adminApp.post("/providers/:id/keys", async (c) => {
  const db = c.env.DB;
  const pid = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  if (!body.key && !body.secret)
    return c.json({ error: { message: "key is required" } }, 400);
  const row = await addKey(db, pid, {
    label: body.label,
    key: body.key || body.secret,
    weight: body.weight,
    priority: body.priority,
    metadata: body.metadata,
  });
  return c.json(publicKeyRow(row), 201);
});

adminApp.put("/keys/:keyId", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  await updateKey(c.env.DB, c.req.param("keyId"), {
    label: body.label,
    key: body.key,
    secret: body.secret,
    enabled: body.enabled,
    weight: body.weight,
    priority: body.priority,
    metadata: body.metadata,
    cooldownUntil: body.cooldownUntil,
  });
  return c.json({ ok: true });
});

adminApp.delete("/keys/:keyId", async (c) => {
  await deleteKey(c.env.DB, c.req.param("keyId"));
  return c.json({ ok: true });
});

function publicKeyRow(k: {
  id: string;
  provider_id: string;
  label: string;
  secret: string;
  enabled: boolean;
  weight: number;
  priority: number;
  cooldown_until: number;
  auth_type: string;
}) {
  return {
    ...k,
    secret:
      k.secret.length > 8
        ? `${k.secret.slice(0, 4)}…${k.secret.slice(-3)}`
        : "•••",
  };
}

// ---- Groups (routing) — aligned with magpie Group fields & strategies ----

function groupSlug(name: string, fallback?: string): string {
  const s = String(name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return s || fallback || `g-${Date.now().toString(36).slice(-5)}`;
}

function toStrArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === "string") return v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  return [];
}

function cleanGroupOptions(body: AnyObj, base: AnyObj = {}): AnyObj {
  const o: AnyObj = { ...base };
  if (body.options && typeof body.options === "object") Object.assign(o, body.options);
  const strKeys = ["note", "listedAs", "pick", "first"];
  for (const k of strKeys) if (body[k] !== undefined) o[k] = String(body[k]).trim();
  if (body.match !== undefined) o.match = toStrArray(body.match);
  if (body.off !== undefined) o.off = toStrArray(body.off);
  if (body.weights !== undefined && body.weights && typeof body.weights === "object") {
    const w: AnyObj = {};
    for (const [k, v] of Object.entries(body.weights)) {
      const n = Number(v);
      if (n > 0) w[k] = Math.min(1000, Math.max(0.1, n));
    }
    o.weights = w;
  }
  if (body.affinity !== undefined) {
    const a = String(body.affinity);
    o.affinity = ["", "session", "turn", "off", "strict"].includes(a) ? a : "";
  }
  if (body.noReroute !== undefined) o.noReroute = Boolean(body.noReroute);
  if (body.firstToken !== undefined) o.firstToken = Math.max(0, Math.floor(Number(body.firstToken) || 0));
  if (body.patience !== undefined) o.patience = Math.max(0, Math.floor(Number(body.patience) || 0));
  if (body.context !== undefined) o.context = Math.max(0, Math.floor(Number(body.context) || 0));
  if (body.output !== undefined) o.output = Math.max(0, Math.floor(Number(body.output) || 0));
  if (body.unlists !== undefined) o.unlists = Boolean(body.unlists);
  if (body.redact !== undefined) o.redact = body.redact === "on" || body.redact === "off" ? body.redact : "";
  if (body.rules !== undefined && Array.isArray(body.rules)) {
    o.rules = body.rules
      .filter((r: AnyObj) => r && typeof r.use === "string" && r.use.trim())
      .map((r: AnyObj) => ({
        use: String(r.use).trim(),
        ...(Array.isArray(r.more) && r.more.length ? { more: toStrArray(r.more) } : {}),
        ...(Number(r.tokens) > 0 ? { tokens: Math.floor(Number(r.tokens)) } : {}),
        ...(r.images ? { images: true } : {}),
        ...(Array.isArray(r.agents) && r.agents.length ? { agents: toStrArray(r.agents) } : {}),
      }));
  }
  return o;
}

async function computeMatchedMembers(db: D1Database, groups: GroupRow[]): Promise<Record<string, string[]>> {
  const rt = await getPluginRuntime(db);
  const { all } = await effectiveProviders(db, rt);
  const catalog: string[] = [];
  for (const p of all) {
    if (!p.enabled) continue;
    for (const m of p.models) if (!m.disabled) catalog.push(`${p.id}/${m.id}`);
  }
  const out: Record<string, string[]> = {};
  for (const g of groups) {
    const pats = Array.isArray(g.options?.match) ? (g.options.match as string[]) : [];
    const named = new Set(g.models || []);
    out[g.id] = pats.length ? [...new Set(catalog.filter((full) => !named.has(full) && pats.some((pat) => matchesGroupPattern(pat, full))))] : [];
  }
  return out;
}



adminApp.get("/group-meta", async (c) => {
  const rt = await getPluginRuntime(c.env.DB);
  return c.json({ strategies: GROUP_STRATEGIES, affinity: AFFINITY_OPTIONS, pluginStrategies: Object.keys(rt.strategies) });
});

adminApp.get("/groups", async (c) => {
  const db = c.env.DB;
  const groups = await listGroups(db);
  const matchedMap = await computeMatchedMembers(db, groups);
  return c.json(groups.map((g) => ({
    ...g,
    members: g.models,
    matched: matchedMap[g.id] || [],
    effectiveMembers: [...g.models, ...(matchedMap[g.id] || [])],
    options: { redact: "follow", ...g.options },
  })));
});

adminApp.post("/groups", async (c) => {
  const db = c.env.DB;
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const id = groupSlug(body.id || body.name || "");
  const existing = await listGroups(db);
  if (existing.some((g) => g.id === id)) return c.json({ error: { message: `路由组 ID "${id}" 已存在` } }, 409);
  const members = body.members !== undefined ? toStrArray(body.members) : toStrArray(body.models);
  await saveGroup(db, {
    id,
    name: String(body.name || id),
    models: members,
    routing: body.routing !== undefined ? normalizeRouting(body.routing) : "",
    options: cleanGroupOptions(body, { redact: "" }),
    enabled: body.enabled ?? (body.disabled !== undefined ? !body.disabled : true),
  });
  return c.json({ ok: true, id }, 201);
});

adminApp.put("/groups/:id", async (c) => {
  const db = c.env.DB;
  const id = c.req.param("id");
  const old = (await listGroups(db)).find((g) => g.id === id);
  if (!old) return c.json({ error: { message: "Group not found" } }, 404);
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const models = body.members !== undefined ? toStrArray(body.members) : body.models !== undefined ? toStrArray(body.models) : old.models;
  await saveGroup(db, {
    id,
    name: body.name !== undefined ? String(body.name) : old.name,
    models,
    routing: body.routing !== undefined ? normalizeRouting(body.routing) : old.routing,
    options: cleanGroupOptions(body, old.options || {}),
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : body.disabled !== undefined ? !body.disabled : old.enabled,
  });
  return c.json({ ok: true });
});

adminApp.delete("/groups/:id", async (c) => {
  await deleteGroup(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

adminApp.get("/routing/preview", async (c) => {
  const model = c.req.query("model") || "";
  const db = c.env.DB;
  const rt = await getPluginRuntime(db);
  const est = Number(c.req.query("tokens") || 0) || undefined;
  const r = await resolveCandidates(db, rt, model, { noAffinity: true, estTokens: est });
  const meta = strategyMeta(r.group ? r.group.routing : "order");
  return c.json({
    model,
    group: r.group || null,
    strategy: r.strategy || "order",
    strategyLabel: meta ? `${meta.label}（${meta.en}）` : (r.strategy || "order"),
    strategyHint: meta?.hint || "",
    trace: r.trace || [],
    affinityMissing: Boolean(r.affinityMissing),
    candidates: r.seats.slice(0, 80).map((s, i) => ({
      rank: i + 1,
      provider: s.provider.id,
      model: s.model.id,
      memberRef: s.memberRef,
      keyId: s.key?.id,
      label: s.label,
      price: s.price,
      contextWindow: s.contextWindow,
    })),
  });
});

function publicGatewayKey(k: { token_hash: string; [key: string]: any }) {
  const { token_hash, ...rest } = k;
  void token_hash;
  return rest;
}

adminApp.get("/gateway-keys", async (c) =>
  c.json((await listGatewayKeys(c.env.DB)).map(publicGatewayKey)),
);

adminApp.post("/gateway-keys", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const row = await createGatewayKey(c.env.DB, {
    name: body.name,
    models: body.models,
    redact: body.redact,
    rateLimitRpm: body.rateLimitRpm ?? body.rate_limit_rpm,
    quotaTokens: body.quotaTokens ?? body.quota_tokens,
  });
  return c.json(row, 201);
});

adminApp.put("/gateway-keys/:id", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  await updateGatewayKey(c.env.DB, c.req.param("id"), {
    name: body.name,
    enabled: body.enabled,
    models: body.models,
    redact: body.redact,
    rateLimitRpm: body.rateLimitRpm,
    quotaTokens: body.quotaTokens,
  });
  return c.json({ ok: true });
});

adminApp.delete("/gateway-keys/:id", async (c) => {
  await deleteGatewayKey(c.env.DB, c.req.param("id"));
  return c.json({ ok: true });
});

// ---- Usage ----

adminApp.get("/usage", async (c) => {
  const period = c.req.query("period") || "24h";
  const now = Date.now();
  const since = period === "today" ? new Date().setHours(0,0,0,0) : period === "7d" ? now - 7*864e5 : period === "30d" ? now - 30*864e5 : now - 864e5;
  const db = c.env.DB;
  return c.json({
    summary: await usageSummary(db, since),
    recent: await usageRecent(db, Number(c.req.query("limit") || 50), c.req.query("provider") || undefined, since),
  });
});

function readDotPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const part of path.split(".").filter(Boolean)) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[Array.isArray(cur) && /^\d+$/.test(part) ? Number(part) : part];
  }
  return cur;
}

// Combined Allowances feed for Usage overview: plugin plan quotas + provider balances/period usage
adminApp.get("/allowances", async (c) => {
  const db = c.env.DB;
  const period = c.req.query("period") || "24h";
  const now = Date.now();
  const since = period === "today" ? new Date().setHours(0,0,0,0) : period === "7d" ? now - 7*864e5 : period === "30d" ? now - 30*864e5 : now - 864e5;
  const rt = await getPluginRuntime(db);
  const [quotas, usage, providers, allKeys] = await Promise.all([
    collectPluginQuotas(db, rt),
    usageSummary(db, since),
    listProviders(db),
    listKeys(db),
  ]);
  const statByProv = new Map<string, AnyObj>();
  for (const row of ((usage as AnyObj).byProvider || []) as AnyObj[]) statByProv.set(String(row.provider_id), row);

  const cards: AnyObj[] = [];
  const coveredPluginIds = new Set<string>();
  for (const q of quotas as AnyObj[]) {
    coveredPluginIds.add(String(q.provider));
    cards.push({
      kind: "plugin",
      provider: q.provider,
      providerName: rt.providers[q.provider]?.name || q.provider,
      keyId: q.account_id,
      accountLabel: q.account,
      user: q.user || undefined,
      plan: q.plan || undefined,
      until: q.until || undefined,
      renew: q.renew || undefined,
      balance: q.balance,
      error: q.error || undefined,
      signIn: q.signIn || undefined,
      windows: Array.isArray(q.windows) ? q.windows : [],
      actions: Array.isArray(q.actions) ? q.actions.slice(0, 4) : [],
      stats: statByProv.get(String(q.provider)) || null,
    });
  }

  const providerCardsGroups = await Promise.all(providers.map(async (p) => {
    const isPluginProvider = p.kind === "plugin" || p.plugin_id;
    if (isPluginProvider) return [] as AnyObj[];
    const keys = allKeys.filter((k) => k.provider_id === p.id);
    const oauthKind = p.options?.oauth === "codex" || p.options?.oauth === "claude" ? p.options.oauth : undefined;
    if (oauthKind) {
      const oKeys = keys.filter((k) => k.auth_type === "oauth" || parseStoredSecret(k.secret).type === "oauth");
      const list = oKeys.slice(0, 4);
      const out = await Promise.all(list.map(async (k) => {
        const q = await fetchSubscriptionQuota(c.env.DB, k, oauthKind);
        const accLabel = k.label || p.name;
        return {
          kind: "provider-plan", provider: p.id, providerName: p.name, keyId: k.id,
          accountLabel: accLabel, user: (q as AnyObj).user || accLabel, plan: q.plan,
          windows: q.windows || [], error: q.error || undefined, signIn: q.signIn || undefined,
          stats: statByProv.get(p.id) || null, off: !p.enabled, oauthKind, iconUrl: oauthKind === "codex" ? brandSvgUrl("OpenAI") : brandSvgUrl("Claude"),
        } as AnyObj;
      }));
      return out;
    }
    const plainKey = (raw: string) => {
      if (raw.startsWith("{")) { try { return String(JSON.parse(raw).key || raw) } catch { return raw } }
      return raw;
    };

    // Coding Plan quota cards (Kimi Code / Zhipu GLM / Command Code), one per API key like magpie
    const src = planQuotaSourceFor(p.base_url, p.options?.presetId as string | undefined);
    if (src && keys.length) {
      const enabledKeys = keys.filter((k) => k.enabled);
      const list = (enabledKeys.length ? enabledKeys : keys).slice(0, 4);
      const results = await Promise.all(list.map(async (k) => {
        try { return { key: k, q: await fetchProviderPlanQuota(p.base_url, p.options?.presetId as string, plainKey(k.secret), p.options || {}) } }
        catch (e) { return { key: k, q: { source: src.kind, error: e instanceof Error ? e.message : String(e), windows: [] as any[] } } }
      }));
      const out: AnyObj[] = [];
      for (const r of results) {
        const q = r.q as any;
        if (!q.windows?.length && q.error === "no plan in the reply") continue; // pay-as-you-go key without plan -> local stats card
        out.push({
          kind: "provider-plan",
          provider: p.id,
          providerName: p.name,
          keyId: r.key.id,
          accountLabel: r.key.label || p.name + " key",
          plan: q.plan,
          renew: q.renew,
          source: q.source,
          windows: q.windows || [],
          error: q.error,
          signIn: q.signIn,
          stats: statByProv.get(p.id) || null,
          off: !p.enabled,
        });
      }
      if (out.length) return out;
    }

    const balanceWindows: AnyObj[] = [];
    const balanceUrl = String(p.options?.balanceUrl || "");
    const balancePath = String(p.options?.balancePath || "");
    if (balanceUrl && keys.length) {
      const firstKey = keys.find((k) => k.enabled) || keys[0];
      try {
        const r = await fetch(balanceUrl, { headers: { Authorization: `Bearer ${plainKey(firstKey.secret)}`, "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
        const data = await r.json().catch(() => null);
        const raw = balancePath ? readDotPath(data, balancePath) : readDotPath(data, "balance") ?? readDotPath(data, "data.balance") ?? readDotPath(data, "total_balance");
        const num = Number(raw);
        if (raw !== undefined && raw !== null && !Number.isNaN(num)) {
          balanceWindows.push({ name: "余额", balance: num, unit: p.options?.balanceUnit || "", balanceText: p.options?.balancePrefix ? String(p.options.balancePrefix) + num : undefined });
        }
      } catch {}
    }
    return [{
      kind: "provider",
      provider: p.id,
      providerName: p.name,
      keyCount: keys.length,
      stats: statByProv.get(p.id) || null,
      budgetTokens: Number(p.options?.tokenBudget || 0) || 0,
      windows: balanceWindows,
      off: !p.enabled,
    }];
  }));
  for (const g of providerCardsGroups) cards.push(...g);

  return c.json({ period, since, cards, totals: usage, hasCheckin: [...rt.authHooks.values()].some((a) => Boolean(a.checkin)) });
});

adminApp.post("/plugins/:pid/accounts/:keyId/action", async (c) => {
  const db = c.env.DB;
  const pid = c.req.param("pid");
  const keyId = c.req.param("keyId");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const actionId = String(body.id || "");
  if (!/^[a-z0-9_-]{1,40}$/.test(actionId)) return c.json({ error: { message: "Invalid action id" } }, 400);
  const rt = await getPluginRuntime(db);
  const authHook = rt.authHooks.get(pid);
  if (!authHook?.action) return c.json({ error: { message: "Plugin has no action hook" } }, 400);
  const keyRow = (await listKeys(db, pid)).find((k) => k.id === keyId);
  if (!keyRow) return c.json({ error: { message: "Account not found" } }, 404);
  try {
    const auth = await getFreshPluginAuth(db, keyRow, authHook);
    let live = auth;
    const client = makeScopedClient(db, keyRow, () => live, (v) => { live = v; });
    void client;
    const res = await authHook.action(async () => live, { id: pid }, { id: actionId, signal: AbortSignal.timeout(30000) });
    return c.json(res || { message: "完成" });
  } catch (e) {
    return c.json({ error: { message: e instanceof Error ? e.message : String(e) } }, 400);
  }
});

// ---- Redaction ----

adminApp.get("/redact", async (c) => {
  const cur = await getSetting<RedactSettings>(
    c.env.DB,
    "redact_settings",
    DEFAULT_REDACT_SETTINGS,
  );
  return c.json({ ...DEFAULT_REDACT_SETTINGS, ...cur });
});

adminApp.put("/redact", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const cur = await getSetting<RedactSettings>(
    c.env.DB,
    "redact_settings",
    DEFAULT_REDACT_SETTINGS,
  );
  const next: RedactSettings = { ...cur, ...body };
  await putSetting(c.env.DB, "redact_settings", next);
  return c.json(next);
});

adminApp.post("/redact/preview", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const cur = await getSetting<RedactSettings>(
    c.env.DB,
    "redact_settings",
    DEFAULT_REDACT_SETTINGS,
  );
  const settings: RedactSettings = body.settings
    ? { ...cur, ...body.settings }
    : cur;
  // Preview masks even if global switch is off so users can test rules before enabling.
  const masker = new Masker({ ...settings, enabled: true }, false);
  const masked = masker.maskText(String(body.text || ""));
  return c.json({ masked, restored: masker.restoreText(masked) });
});

// ---- Plugins ----

adminApp.get("/plugins", async (c) => {
  const rt = await getPluginRuntime(c.env.DB);
  const ctrl = await getPluginControl(c.env.DB);
  return c.json({
    sources: rt.sourcesStatus,
    providerConfigs: Object.fromEntries(
      Object.entries(rt.providers).map(([k, v]) => [
        k,
        {
          name: v.name,
          api: v.api,
          npm: v.npm,
          modelCount: Object.keys(v.models || {}).length,
        },
      ]),
    ),
    strategies: Object.keys(rt.strategies),
    middlewareCount: rt.middleware.length,
    control: ctrl,
  });
});

adminApp.put("/plugins/:name", async (c) => {
  const db = c.env.DB;
  const name = c.req.param("name");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const ctrl = { ...(await getPluginControl(db)) } as PluginControlMap;
  ctrl[name] = {
    ...ctrl[name],
    ...(body.off !== undefined ? { off: Boolean(body.off) } : {}),
    ...(body.options !== undefined ? { options: body.options } : {}),
  };
  await savePluginControl(db, ctrl);
  return c.json({ ok: true });
});

adminApp.get("/plugins/quotas", async (c) => {
  const rt = await getPluginRuntime(c.env.DB);
  return c.json({
    data: await collectPluginQuotas(
      c.env.DB,
      rt,
      c.req.query("provider") || undefined,
    ),
  });
});

// Plugin login: API key method or OAuth (auto polling or code paste).
adminApp.post("/plugins/:pid/login", async (c) => {
  const db = c.env.DB;
  const pid = c.req.param("pid");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const rt = await getPluginRuntime(db);
  const authHook = rt.authHooks.get(pid);
  if (!authHook)
    return c.json(
      { error: { message: `Plugin provider ${pid} not found` } },
      404,
    );
  const methods = authHook.methods || [{ type: "api", label: "API key" }];
  const method = methods[body.method ?? 0];
  if (!method)
    return c.json({ error: { message: "Invalid method index" } }, 400);

  if (method.type === "api") {
    let authObj: AnyObj;
    if (typeof method.authorize === "function") {
      const res = await method.authorize(body.inputs);
      if (!res || res.type !== "success" || !res.key)
        return c.json(
          { error: { message: res?.error || "API key rejected" } },
          400,
        );
      authObj = {
        type: "api",
        key: res.key,
        ...(res.metadata ? { metadata: res.metadata } : {}),
      };
    } else {
      const key = body.key || body.inputs?.key;
      if (!key) return c.json({ error: { message: "key is required" } }, 400);
      authObj = {
        type: "api",
        key,
        ...(body.inputs ? { metadata: body.inputs } : {}),
      };
    }
    await savePluginAuth(db, body.provider || pid, authObj);
    return c.json({
      ok: true,
      status: "signed-in",
      provider: body.provider || pid,
    });
  }

  if (method.type === "oauth" && typeof method.authorize === "function") {
    try {
      const res = await method.authorize(body.inputs);
      if (!res || res.type === "failed" || !res.callback)
        return c.json(
          { error: { message: res?.error || "OAuth could not start" } },
          400,
        );
      if (res.method === "auto") {
        const task = Promise.resolve()
          .then(() => res.callback())
          .then(async (out: AnyObj) => {
            if (out?.type === "success")
              await savePluginAuth(
                db,
                out.provider || pid,
                normalizeOAuthResult(out),
              );
          })
          .catch((e) => console.warn("oauth auto callback failed:", e));
        const exec = safeExecCtx(c);
        if (exec) exec.waitUntil(task);
        else await task;
        return c.json({
          ok: true,
          status: "pending",
          url: res.url,
          instructions: res.instructions,
        });
      }
      const loginId = crypto.randomUUID();
      pendingLogins.set(loginId, {
        cb: res.callback,
        provider: pid,
        expires: Date.now() + 15 * 60 * 1000,
      });
      return c.json({
        ok: true,
        status: "code_required",
        loginId,
        url: res.url,
        instructions: res.instructions,
      });
    } catch (e) {
      return c.json(
        { error: { message: e instanceof Error ? e.message : String(e) } },
        400,
      );
    }
  }
  return c.json({ error: { message: "Unsupported auth method" } }, 400);
});

adminApp.post("/plugins/login/:loginId/complete", async (c) => {
  const loginId = c.req.param("loginId");
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const entry = pendingLogins.get(loginId);
  if (!entry || entry.expires < Date.now())
    return c.json({ error: { message: "Login session expired" } }, 400);
  try {
    const out = await entry.cb(String(body.code || ""), {
      signal: new AbortController().signal,
    });
    if (!out || out.type !== "success")
      return c.json(
        { error: { message: out?.error || "Sign-in failed" } },
        400,
      );
    pendingLogins.delete(loginId);
    await savePluginAuth(
      c.env.DB,
      out.provider || entry.provider,
      out.key ? out : normalizeOAuthResult(out),
    );
    return c.json({ ok: true, status: "signed-in" });
  } catch (e) {
    return c.json(
      { error: { message: e instanceof Error ? e.message : String(e) } },
      400,
    );
  }
});

adminApp.post("/plugins/:pid/accounts/:keyId/checkin", async (c) => {
  const rt = await getPluginRuntime(c.env.DB);
  const item = await runAccountCheckin(
    c.env.DB,
    rt,
    c.req.param("pid"),
    c.req.param("keyId"),
  ).catch((e: Error) => ({ error: e.message }));
  if ("error" in item && item.error)
    return c.json({ error: { message: item.error } }, 400);
  return c.json(item);
});

adminApp.get("/checkin", async (c) => {
  const db = c.env.DB;
  const rt = await getPluginRuntime(db);
  const settings = await getCheckinSettings(db);
  const lastRun = await getSetting(db, "last_checkin_run", null);
  const accounts: any[] = [];
  for (const [pid, authHook] of rt.authHooks) {
    if (!authHook.checkin) continue;
    const keys = await listKeys(db, pid);
    for (const k of keys) {
      const m = k.metadata || {};
      accounts.push({
        provider: pid,
        keyId: k.id,
        label: k.label,
        enabled: k.enabled,
        override:
          k.id in settings.accountOverrides
            ? settings.accountOverrides[k.id]
            : undefined,
        included:
          !settings.disabledProviders.includes(pid) &&
          (k.id in settings.accountOverrides
            ? Boolean(settings.accountOverrides[k.id])
            : m.checkin !== false),
        lastCheckinDate: m.lastCheckinDate || null,
        lastCheckinAt: m.lastCheckinAt || null,
        lastCheckinResult: m.lastCheckinResult || null,
      });
    }
  }
  return c.json({ settings, lastRun, accounts });
});

adminApp.put("/checkin", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const cur = await getCheckinSettings(c.env.DB);
  const settings = await saveCheckinSettings(c.env.DB, {
    enabled: body.enabled ?? cur.enabled,
    disabledProviders: Array.isArray(body.disabledProviders)
      ? body.disabledProviders
      : cur.disabledProviders,
    accountOverrides: body.accountOverrides ?? cur.accountOverrides,
  });
  return c.json(settings);
});

adminApp.post("/checkin/run", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as AnyObj;
  const r = await runScheduledCheckins(c.env.DB, {
    force: body.force ?? true,
    provider: body.provider,
  });
  return c.json(r);
});

// ---- MCP tools introspection & management ----
adminApp.get("/mcp-tools", async (c) => {
  const rt = await getPluginRuntime(c.env.DB);
  const origin = new URL(c.req.url).origin;
  const tools = rt.tools.map((t) => ({
    name: `${t.plugin}_${t.name}`.replace(/[^a-zA-Z0-9_-]/g, "_"),
    plugin: t.plugin,
    tool: t.name,
    description: String(t.def?.description || ""),
    inputSchema: buildObjectSchema(t.def.args).inputSchema,
  }));
  return c.json({
    tools,
    endpoints: {
      streamableHttp: `${origin}/mcp/petrel/tools`,
      httpSse: `${origin}/mcp/petrel/tools/sse`,
      messages: `${origin}/mcp/petrel/tools/messages`,
    },
  });
});

async function savePluginAuth(db: D1Database, pid: string, authObj: AnyObj) {
  const existing = await listKeys(db, pid);
  const accId = authObj.accountId || authObj.email || authObj.metadata?.email;
  const label = accId || `${pid} account`;
  const match = existing.find((k) => {
    const s = parseStoredAuth(k.secret);
    return accId
      ? (s.accountId || s.email || s.metadata?.email) === accId
      : k.secret === JSON.stringify(authObj);
  });
  if (match)
    await updateKey(db, match.id, {
      secret: JSON.stringify(authObj),
      authType: authObj.type === "oauth" ? "oauth" : "api",
      label,
    });
  else
    await addKey(db, pid, {
      label,
      key: JSON.stringify(authObj),
      authType: authObj.type === "oauth" ? "oauth" : "api",
      metadata: { accountId: authObj.accountId },
    });
}

function normalizeOAuthResult(out: AnyObj): AnyObj {
  const { type, ...rest } = out;
  if (type === "success" && rest.refresh) return { type: "oauth", ...rest };
  return { type: "oauth", ...rest };
}

function safeExecCtx(
  c: Context,
): { waitUntil(p: Promise<unknown>): void } | undefined {
  try {
    return c.executionCtx as any;
  } catch {
    return undefined;
  }
}
