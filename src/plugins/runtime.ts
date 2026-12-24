import {
  pluginSources,
  type BundledPluginSource,
} from "virtual:petrel-plugins";
import {
  addKey,
  getSetting,
  listKeys,
  putSetting,
  updateKey,
} from "../db/store";
import type { KeyRow, ModelInfo, ProviderRow, UsageRow } from "../types";
import { modelWire, upstreamPath, upstreamProtocolFor } from "../gateway/protocols";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (...args: any[]) => any;
type AnyObj = Record<string, any>;

export interface MiddlewareEntry {
  name: string;
  shortName: string;
  hooks: {
    onRequest?: AnyFn;
    onAccount?: AnyFn;
    onProvider?: AnyFn;
    onEvent?: AnyFn;
    onResponse?: AnyFn;
  };
  events?: string[];
  options: AnyObj;
}

export interface AsyncHookEntry {
  name: string;
  onRequest?: AnyFn;
  onResponse?: AnyFn;
  onSignIn?: AnyFn;
  options: AnyObj;
  timeoutMs: number;
}

export interface AuthHook {
  provider: string;
  methods?: AnyObj[];
  loader?: AnyFn;
  usage?: AnyFn;
  refresh?: AnyFn;
  refreshLead?: number;
  checkin?: AnyFn;
  action?: AnyFn;
  icon?: string;
  keysUrl?: string;
  maxConcurrency?: number;
  [k: string]: unknown;
}

export interface PluginRuntime {
  providerIcons: Record<string, string>;
  providers: Record<string, AnyObj>; // from config hook: cfg.provider
  authHooks: Map<string, AuthHook>;
  modelsHooks: Map<string, AnyFn>;
  chatHeadersHooks: AnyFn[];
  middleware: MiddlewareEntry[];
  strategies: Record<string, AnyFn>;
  usageHooks: { fn: AnyFn; options: AnyObj }[];
  asyncHooks: AsyncHookEntry[];
  tools: { plugin: string; name: string; def: AnyObj }[];
  sourcesStatus: {
    spec: string;
    displayName?: string;
    icon?: string;
    name: string;
    shortName: string;
    version: string;
    off: boolean;
    options: AnyObj | null;
    error: string | null;
    providers: string[];
    middleware: boolean;
    strategies: string[];
    hooks: boolean;
  }[];
}

export interface PluginControlMap {
  [key: string]: { off?: boolean; options?: AnyObj };
}

const cfgCache = new WeakMap<D1Database, Promise<PluginControlMap>>();

export async function getPluginControl(
  db: D1Database,
): Promise<PluginControlMap> {
  let p = cfgCache.get(db);
  if (!p) {
    p = getSetting<PluginControlMap>(db, "plugin_control", {});
    cfgCache.set(db, p);
  }
  return p;
}

export async function savePluginControl(
  db: D1Database,
  map: PluginControlMap,
): Promise<void> {
  cfgCache.delete(db);
  await putSetting(db, "plugin_control", map);
}

function sourceEnabled(
  s: BundledPluginSource,
  ctrl: PluginControlMap,
): boolean {
  const c = ctrl[s.name] || ctrl[s.spec] || ctrl[s.shortName];
  if (c && typeof c.off === "boolean") return !c.off;
  return !s.manifestOff;
}

function sourceOptions(
  s: BundledPluginSource,
  ctrl: PluginControlMap,
  useDefaults = true,
): AnyObj {
  const c = ctrl[s.name] || ctrl[s.spec] || ctrl[s.shortName];
  if (c?.options !== undefined) return c.options;
  if (s.manifestOptions) return s.manifestOptions;
  if (
    useDefaults &&
    s.pkg.petrel?.options &&
    typeof s.pkg.petrel.options === "object"
  )
    return s.pkg.petrel.options;
  return {};
}

function makeBaseClient(
  db: D1Database,
  cfgRef: { current: AnyObj },
  boundKey?: KeyRow,
): { client: AnyObj; getAuth?: never } {
  const client: AnyObj = {
    app: {
      log: async (arg: AnyObj | string) => {
        if (typeof arg === "string") console.log(`[petrel-plugin] ${arg}`);
        else
          console.log(
            `[petrel-plugin:${arg?.body?.level || "info"}] ${arg?.body?.message || ""}`,
          );
        return { data: true };
      },
    },
    tui: { showToast: async () => ({ data: true }) },
    config: { get: async () => ({ data: cfgRef.current }) },
    auth: {
      set: async (optsOrFull: AnyObj, maybeBody?: AnyObj) => {
        const opts = optsOrFull || {};
        const body = maybeBody ?? opts.body;
        if (!body || typeof body !== "object") return { data: undefined };
        const pid = opts?.path?.id || body.provider || "unknown";
        if (boundKey) {
          await updateKey(db, boundKey.id, {
            secret: JSON.stringify(body),
            authType: body.type === "oauth" ? "oauth" : "api",
          });
        } else {
          await addKey(db, pid, {
            label: body.email || body.accountId || `${pid} plugin`,
            key: JSON.stringify(body),
            authType: body.type === "oauth" ? "oauth" : "api",
          });
        }
        return { data: true };
      },
      remove: async (opts: AnyObj) => ({ data: undefined }),
      lock: async (_opts: AnyObj, fn: (stored: AnyObj) => AnyObj) => {
        const stored = boundKey ? parseStoredAuth(boundKey.secret) : null;
        return fn(stored as AnyObj);
      },
    },
  };
  return { client };
}

export function parseStoredAuth(secret: string): AnyObj {
  if (secret && (secret.startsWith("{") || secret.startsWith('"'))) {
    try {
      const v = JSON.parse(secret);
      if (v && typeof v === "object") return v;
    } catch {}
  }
  return { type: "api", key: secret };
}

let runtimeCache: { key: string; value: Promise<PluginRuntime> } | null = null;

export function getPluginRuntime(db: D1Database): Promise<PluginRuntime> {
  const ctrlPromise = getPluginControl(db);
  return ctrlPromise.then((ctrl) => {
    const key = JSON.stringify(ctrl);
    if (runtimeCache?.key === key) return runtimeCache.value;
    const value = buildRuntime(db, ctrl).catch((e) => {
      runtimeCache = null;
      throw e;
    });
    runtimeCache = { key, value };
    return value;
  });
}

async function withTimeout<T>(
  p: Promise<T> | T,
  ms: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(p),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch (e) {
    console.warn("plugin hook threw:", e);
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function buildRuntime(
  db: D1Database,
  ctrl: PluginControlMap,
): Promise<PluginRuntime> {
  const rt: PluginRuntime = {
    providerIcons: {},
    providers: {},
    authHooks: new Map(),
    modelsHooks: new Map(),
    chatHeadersHooks: [],
    middleware: [],
    strategies: {},
    usageHooks: [],
    asyncHooks: [],
    tools: [],
    sourcesStatus: [],
  };
  const sharedOpenCodeCfg: AnyObj = { provider: {} };
  const cfgRef = { current: sharedOpenCodeCfg };

  for (const s of pluginSources) {
    const enabled = sourceEnabled(s, ctrl);
    const options = sourceOptions(s, ctrl);
    const st: PluginRuntime["sourcesStatus"][number] = {
      spec: s.spec,
      name: s.name,
      displayName: String((s.pkg.petrel as any)?.name || s.name),
      icon: typeof (s.pkg.petrel as any)?.icon === 'string' ? String((s.pkg.petrel as any).icon) : undefined,
      shortName: s.shortName,
      version: s.pkg.version,
      off: !enabled,
      options: sourceOptions(s, ctrl, false),
      error: s.error,
      providers: [],
      middleware: false,
      strategies: [],
      hooks: false,
    };
    rt.sourcesStatus.push(st);
    if (!enabled || s.error) continue;

    const { client } = makeBaseClient(db, cfgRef);
    const readOption = (a: any, b?: any) => {
      const key = b === undefined ? a : b
      if (b !== undefined && options && typeof options[a] === 'object' && options[a] !== null && key in options[a]) return options[a][key]
      return options ? options[key] : undefined
    }
    const petrelCapabilities = {
      option: readOption,
      options,
      cardActions: true,
      checkinActionRequired: true,
      load: () => 0,
      tag: () => {},
    };
    const input: AnyObj = {
      client,
      project: { id: "petrel", worktree: "" },
      directory: "",
      worktree: "",
      serverUrl: "https://petrel.local",
      experimental_workspace: { register: () => {} },
      $: async () => {
        throw new Error(
          "Shell ($) is not available in Cloudflare Workers plugins",
        );
      },
      // PluginInput compatibility field (OpenCode/magpie plugins read input.magpie.*); petrel alias provided too.
      magpie: petrelCapabilities,
      petrel: petrelCapabilities,
    };

    // 1) Provider plugin main module (OpenCode v1 style)
    const mainMod = s.modules.main;
    if (mainMod) {
      const fns: AnyFn[] = [];
      const seen = new Set<unknown>();
      const push = (f: unknown) => {
        if (typeof f === "function" && !seen.has(f)) {
          seen.add(f);
          fns.push(f as AnyFn);
        }
      };
      if (
        mainMod.default &&
        typeof mainMod.default === "object" &&
        typeof mainMod.default.server === "function"
      )
        push(mainMod.default.server);
      else push(mainMod.default);
      push(mainMod.server);
      for (const [k, v] of Object.entries(mainMod)) {
        if (k === "default" || k === "_internal" || k === "server") continue;
        push(v);
      }
      for (const fn of fns) {
        try {
          const hooks = (await withTimeout(
            Promise.resolve(fn(input, options)),
            10000,
            null,
          )) as AnyObj | null;
          if (!hooks || typeof hooks !== "object") continue;
          if (typeof hooks.config === "function") {
            await withTimeout(
              Promise.resolve(hooks.config(sharedOpenCodeCfg)),
              10000,
              undefined,
            );
            for (const [pid, pv] of Object.entries(
              sharedOpenCodeCfg.provider || {},
            )) {
              rt.providers[pid] = pv as AnyObj;
            }
          }
          if (hooks.auth?.provider) {
            const pid = String(hooks.auth.provider);
            rt.authHooks.set(pid, hooks.auth as AuthHook);
            if (!st.providers.includes(pid)) st.providers.push(pid);
            const m =
              rt.providers[pid] ||
              (rt.providers[pid] = { name: pid, models: {} });
            if (!m.name) m.name = pid;
          }
          if (
            hooks.provider?.id &&
            typeof hooks.provider.models === "function"
          ) {
            rt.modelsHooks.set(
              String(hooks.provider.id),
              hooks.provider.models,
            );
          }
          else if (hooks.auth?.provider && typeof hooks.auth.models === "function") {
            // Compat: some plugins expose models(getAuth) under auth.models
            const pid = String(hooks.auth.provider);
            const mfn = hooks.auth.models;
            rt.modelsHooks.set(pid, (_prov: any, ctx: any) => mfn(async () => ctx?.auth ?? null));
          }
          if (typeof hooks["chat.headers"] === "function")
            rt.chatHeadersHooks.push(hooks["chat.headers"]);
          if (hooks.tool && typeof hooks.tool === "object") {
            for (const [tname, def] of Object.entries(hooks.tool))
              rt.tools.push({
                plugin: s.shortName,
                name: tname,
                def: def as AnyObj,
              });
          }
        } catch (e) {
          st.error = e instanceof Error ? e.message : String(e);
        }
      }
    }

    // 2) Middleware module
    const mwMod = s.modules.middleware;
    if (mwMod) {
      const exp = (
        mwMod.default && typeof mwMod.default === "object"
          ? { ...mwMod, ...mwMod.default }
          : mwMod
      ) as AnyObj;
      const hooks: MiddlewareEntry["hooks"] = {};
      for (const k of [
        "onRequest",
        "onAccount",
        "onProvider",
        "onEvent",
        "onResponse",
      ] as const) {
        if (typeof exp[k] === "function") hooks[k] = exp[k];
      }
      if (Object.keys(hooks).length) {
        st.middleware = true;
        rt.middleware.push({
          name: s.name,
          shortName: s.shortName,
          hooks,
          events: Array.isArray(exp.events) ? exp.events : undefined,
          options,
        });
      }
    }

    // 3) Gateway strategies & usage hook
    const gwMod = s.modules.gateway;
    if (gwMod) {
      const exp = (
        gwMod.default && typeof gwMod.default === "object"
          ? { ...gwMod, ...gwMod.default }
          : gwMod
      ) as AnyObj;
      if (exp.strategies && typeof exp.strategies === "object") {
        for (const [k, fn] of Object.entries(exp.strategies)) {
          if (typeof fn === "function") {
            rt.strategies[`${s.shortName}/${k}`] = fn as AnyFn;
            st.strategies.push(`${s.shortName}/${k}`);
          }
        }
      }
      if (typeof exp.onUsage === "function")
        rt.usageHooks.push({ fn: exp.onUsage, options });
    }

    // 4) Async gateway request hooks
    const hkMod = s.modules.hooks;
    if (hkMod) {
      if (
        typeof hkMod.onRequest === "function" ||
        typeof hkMod.onResponse === "function"
      ) {
        const timeoutMs = Math.min(
          30000,
          Math.max(100, Number(options.gatewayTimeoutMs) || 1000),
        );
        rt.asyncHooks.push({
          name: s.name,
          onRequest: hkMod.onRequest,
          onResponse: hkMod.onResponse,
          onSignIn: hkMod.onSignIn,
          options,
          timeoutMs,
        });
        st.hooks = true;
      }
    }
  }
  for (const src of pluginSources) {
    const st = rt.sourcesStatus.find((x) => x.spec === src.spec);
    if (!st || st.off) continue;
    const pkgIcon = typeof (src.pkg.petrel as any)?.icon === 'string' ? String((src.pkg.petrel as any).icon) : '';
    for (const pid of st.providers) {
      const icon = String(rt.authHooks.get(pid)?.icon || rt.providers[pid]?.icon || pkgIcon || '');
      if (icon) rt.providerIcons[pid] = icon;
    }
  }
  return rt;
}

// ---- Scoped auth helpers ----

export function makeScopedClient(
  db: D1Database,
  keyRow: KeyRow,
  getCurrent: () => AnyObj,
  setCurrent: (v: AnyObj) => void,
): AnyObj {
  return {
    app: {
      log: async (arg: AnyObj | string) => {
        console.log(
          `[petrel-plugin] ${typeof arg === "string" ? arg : arg?.body?.message || ""}`,
        );
        return { data: true };
      },
    },
    tui: { showToast: async () => ({ data: true }) },
    config: { get: async () => ({ data: { provider: {} } }) },
    auth: {
      set: async (optsOrFull: AnyObj, maybeBody?: AnyObj) => {
        const body = maybeBody ?? optsOrFull?.body;
        if (!body || typeof body !== "object") return { data: undefined };
        setCurrent(body);
        const label =
          body.accountId || body.metadata?.email || body.email || keyRow.label;
        await updateKey(db, keyRow.id, {
          secret: JSON.stringify(body),
          authType: body.type === "oauth" ? "oauth" : "api",
          label,
        });
        return { data: true };
      },
      remove: async () => ({ data: undefined }),
      lock: async (_opts: AnyObj, fn: (stored: AnyObj) => AnyObj) => {
        const prev = accountLockChains.get(keyRow.id) || Promise.resolve()
        const run = prev.then(() => fn(getCurrent()), () => fn(getCurrent()))
        accountLockChains.set(keyRow.id, run.then(() => undefined, () => undefined))
        return run
      },
    },
  };
}

const accountLockChains = new Map<string, Promise<unknown>>();
const accountAuthHolders = new Map<string, { value: AnyObj }>();
const inflightRefresh = new Map<string, Promise<AnyObj>>();

export async function getFreshPluginAuth(
  db: D1Database,
  keyRow: KeyRow,
  authHook: AuthHook | undefined,
): Promise<AnyObj> {
  let current = parseStoredAuth(keyRow.secret);
  const setCurrent = (v: AnyObj) => {
    current = v;
  };
  if (current.type === "oauth" && current.expires && authHook?.refresh) {
    const lead = authHook.refreshLead ?? 5 * 60 * 1000;
    if (Date.now() + lead >= Number(current.expires)) {
      const ck = keyRow.id;
      let p = inflightRefresh.get(ck);
      if (!p) {
        p = (async () => {
          try {
            const res = await withTimeout(
              Promise.resolve(
                authHook.refresh!(current, { id: authHook.provider }),
              ),
              15000,
              undefined,
            );
            if (res && typeof res === "object") {
              const merged = { ...current, ...res };
              await updateKey(db, keyRow.id, {
                secret: JSON.stringify(merged),
                authType: "oauth",
              });
              return merged;
            }
          } catch (e) {
            console.warn(`plugin refresh failed for ${keyRow.id}:`, e);
          }
          return current;
        })().finally(() => {
          inflightRefresh.delete(ck);
        });
        inflightRefresh.set(ck, p);
      }
      current = await p;
    }
  }
  const { client } = (() => {
    let getC = () => current;
    void getC;
    return { client: makeScopedClient(db, keyRow, () => current, setCurrent) };
  })();
  void client;
  return current;
}

const loaderCache = new Map<string, AnyObj>();

export interface PluginRequestTarget {
  fetchFn: typeof fetch;
  url: string;
  headers: Record<string, string>;
  body: AnyObj;
  targetProtocol: ReturnType<typeof upstreamProtocolFor>;
  apiModel: string;
}

export async function preparePluginRequest(
  db: D1Database,
  rt: PluginRuntime,
  provider: ProviderRow,
  keyRow: KeyRow,
  model: ModelInfo,
  ir: IRRequestLike,
  targetBody: AnyObj,
  callerInfo: { agent?: string; name?: string; via?: string[] },
  sessionId?: string,
): Promise<PluginRequestTarget> {
  const pid = provider.plugin_id || provider.id;
  const authHook = rt.authHooks.get(pid);
  const stored = await getFreshPluginAuth(db, keyRow, authHook);
  let holder = accountAuthHolders.get(keyRow.id);
  if (!holder) { holder = { value: stored }; accountAuthHolders.set(keyRow.id, holder); }
  else holder.value = stored;
  const client = makeScopedClient(db, keyRow, () => holder!.value, (v) => { holder!.value = v; });
  const getAuth = async () => holder!.value;

  const wire = modelWire(model);
  const targetProtocol = upstreamProtocolFor(wire.npm || model.provider?.npm || provider.npm || rt.providers[pid]?.npm, undefined);
  const apiModel = String(wire.apiId || model.id || ir.apiModel || ir.model);
  const body = { ...targetBody, model: apiModel };

  const loaderKey = `${keyRow.id}:${stored.type}`;
  let loaderRes: AnyObj | undefined = loaderCache.get(loaderKey);
  if (!loaderRes) {
    loaderRes = (await withTimeout(
      Promise.resolve(authHook?.loader ? authHook.loader(getAuth, { id: apiModel, name: model.name }) : {}),
      10000,
      {},
    )) || {};
    if (loaderCache.size > 200) loaderCache.clear();
    loaderCache.set(loaderKey, loaderRes as AnyObj);
  }
  loaderRes = loaderRes || {};

  const cfgProv = rt.providers[pid] || {};
  const baseURL = String(
    loaderRes.baseURL || wire.baseUrl || cfgProv.api || provider.base_url || defaultBaseFor(targetProtocol),
  ).replace(/\/+$/, "");
  const url =
    baseURL + upstreamPath(targetProtocol, apiModel, Boolean(ir.stream));
  const apiKey =
    loaderRes.apiKey || (holder.value.type === "api" ? holder.value.key : holder.value.access);
  const headers: Record<string, string> = {};
  const put = (obj?: AnyObj) => {
    if (!obj) return;
    for (const [k, v] of Object.entries(obj))
      if (v !== undefined && v !== null) headers[k.toLowerCase()] = String(v);
  };
  if (apiKey) {
    if (targetProtocol === "anthropic") headers["x-api-key"] = apiKey;
    else if (targetProtocol === "gemini") headers["x-goog-api-key"] = apiKey;
    else headers.authorization = `Bearer ${apiKey}`;
  }
  put(loaderRes.headers);
  headers["content-type"] = "application/json";
  if (targetProtocol === "anthropic")
    headers["anthropic-version"] = headers["anthropic-version"] || "2023-06-01";
  // Caller identity is passed via chat.headers input.caller above; internal caller headers are
  // intentionally not placed on wire headers so they never leak to upstream vendors.

  for (const ch of rt.chatHeadersHooks) {
    const out = { headers: {} as Record<string, string> };
    await withTimeout(
      Promise.resolve(
        ch(
          {
            model: { providerID: pid, id: model.id },
            sessionID: sessionId || "",
            agent: "build",
            caller: {
              agent: callerInfo.agent || "unknown",
              name: callerInfo.name || "",
              via: callerInfo.via || [],
            },
          },
          out,
        ),
      ),
      2000,
      undefined,
    );
    put(out.headers);
  }

  const fetchFn = (loaderRes.fetch || fetch) as typeof fetch;
  return { fetchFn, url, headers, body, targetProtocol, apiModel };
}

export interface IRRequestLike {
  model: string;
  apiModel?: string;
  stream: boolean;
}

function defaultBaseFor(protocol: string): string {
  if (protocol === "anthropic") return "https://api.anthropic.com/v1";
  if (protocol === "gemini")
    return "https://generativelanguage.googleapis.com/v1beta";
  return "https://api.openai.com/v1";
}

// ---- Plugin provider models & quotas ----

export async function pluginModelsForAccount(
  db: D1Database,
  rt: PluginRuntime,
  pid: string,
  keyRow: KeyRow,
): Promise<{ models: ModelInfo[]; fellBack: boolean }> {
  const cfgProv = rt.providers[pid] || { name: pid, models: {} };
  const baseModels: Record<string, AnyObj> = { ...(cfgProv.models || {}) };
  const normalized = Object.fromEntries(
    Object.entries(baseModels).map(([k, m]) => [k, { ...m, id: (m as AnyObj).id || k }]),
  );
  const fallbackList = Object.values(normalized) as ModelInfo[];
  const modelsHook = rt.modelsHooks.get(pid);
  if (!modelsHook) return { models: fallbackList, fellBack: false };
  const auth = await getFreshPluginAuth(db, keyRow, rt.authHooks.get(pid));
  const res = await withTimeout(
    Promise.resolve(
      modelsHook({ id: pid, ...cfgProv, models: normalized }, { auth }),
    ),
    25000,
    null,
  );
  if (
    !res ||
    typeof res !== "object" ||
    (res as any)[Symbol.for("petrel.fellBack")] ||
    (res as any)[Symbol.for("magpie.fellBack")]
  ) {
    return { models: fallbackList, fellBack: true };
  }
  const live: ModelInfo[] = (Array.isArray(res)
    ? (res as any[]).map((m) => ({ ...m, id: String(m?.id || '') }))
    : Object.entries(res as Record<string, AnyObj>).map(([key, m]) => ({ ...m, id: String((m as AnyObj)?.id || key) })))
    .filter((m) => (m as AnyObj).status !== "deprecated");
  if (!live.length) return { models: fallbackList, fellBack: true };
  return { models: live, fellBack: false };
}

export async function collectPluginQuotas(
  db: D1Database,
  rt: PluginRuntime,
  providerFilter?: string,
): Promise<AnyObj[]> {
  const out: AnyObj[] = [];
  for (const [pid, authHook] of rt.authHooks) {
    if (providerFilter && pid !== providerFilter) continue;
    if (!authHook.usage) continue;
    const keys = await listKeys(db, pid);
    for (const keyRow of keys) {
      if (!keyRow.enabled) continue;
      const stored = parseStoredAuth(keyRow.secret);
      const current = { value: stored };
      const client = makeScopedClient(
        db,
        keyRow,
        () => current.value,
        (v) => {
          current.value = v;
        },
      );
      const input: AnyObj = { client, directory: "", worktree: "", petrel: {} };
      try {
        const u = await withTimeout(
          Promise.resolve(
            authHook.usage(async () => current.value, { id: pid }),
          ),
          15000,
          { error: "timeout", windows: [] },
        );
        void input;
        out.push({
          provider: pid,
          account: keyRow.label || keyRow.id,
          account_id: keyRow.id,
          ...((u as AnyObj) || {}),
        });
      } catch (e) {
        out.push({
          provider: pid,
          account: keyRow.label || keyRow.id,
          error: e instanceof Error ? e.message : String(e),
          windows: [],
        });
      }
    }
  }
  return out;
}

export async function runPluginUsageHooks(
  rt: PluginRuntime,
  row: UsageRow,
): Promise<void> {
  for (const { fn, options } of rt.usageHooks) {
    try {
      await withTimeout(
        Promise.resolve(
          fn(
            {
              provider: row.provider_id,
              account: row.account_label,
              key: row.gateway_key_id || undefined,
              model: row.model,
              inputTokens: row.input_tokens,
              outputTokens: row.output_tokens,
              tokens: row.input_tokens + row.output_tokens,
              ms: row.ms,
              ttftMs: row.ttft_ms || undefined,
              status: row.status,
              error: row.error_type || undefined,
              cost: row.cost || undefined,
            },
            options,
          ),
        ),
        1000,
        undefined,
      );
    } catch (e) {
      console.warn("plugin onUsage error:", e);
    }
  }
}

// ---- Async gateway request hooks ----

export interface AsyncHookContext {
  protocol: string;
  model: string;
  stream: boolean;
  path: string;
  agent?: string;
  caller?: { agent: string; name: string; via: string[] };
  key?: { id: string; name: string };
  session?: string;
  cwd?: string;
  query?: string;
  options?: AnyObj;
  signal: AbortSignal;
  report?: (code: string, bytes: number) => void;
}

export async function runAsyncRequestHooks(
  rt: PluginRuntime,
  body: AnyObj,
  baseCtx: Omit<AsyncHookContext, "signal" | "options">,
): Promise<{ body: AnyObj; active: AsyncHookEntry[] }> {
  let current = body;
  const active: AsyncHookEntry[] = [];
  const totalBudget = Math.min(
    10000,
    Math.max(
      2000,
      rt.asyncHooks.reduce((s, h) => s + h.timeoutMs, 0),
    ),
  );
  const chainDeadline = Date.now() + totalBudget;

  for (const h of rt.asyncHooks) {
    if (!h.onRequest) continue;
    const remaining = chainDeadline - Date.now();
    if (remaining <= 50) break;
    const timeoutMs = Math.min(h.timeoutMs, Math.max(100, remaining));
    const copy = structuredClone(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const ctx: AsyncHookContext = {
      ...baseCtx,
      options: h.options,
      signal: controller.signal,
      report: (code: string, bytes: number) =>
        console.log(`[plugin-hook ${h.name}] ${code} ${bytes}`),
    };
    try {
      const res = await Promise.race([
        Promise.resolve(h.onRequest(structuredClone(copy), ctx)),
        new Promise<undefined>((resolve) => {
          setTimeout(() => resolve(undefined), timeoutMs);
        }),
      ]);
      // Validate: model, stream, client tools / tool_choice changes are rolled back per plugin docs.
      if (res && typeof res === "object" && !Array.isArray(res)) {
        const sameModel = String(res.model ?? "") === String(copy.model ?? "");
        const sameStream = Boolean(res.stream) === Boolean(copy.stream);
        const sameTools =
          JSON.stringify(res.tools ?? null) ===
            JSON.stringify(copy.tools ?? null) &&
          JSON.stringify(res.tool_choice ?? null) ===
            JSON.stringify(copy.tool_choice ?? null);
        if (sameModel && sameStream && sameTools) {
          current = res;
          active.push(h);
        } else {
          console.warn(
            `async hook ${h.name} modified protected fields; rolled back`,
          );
        }
      }
    } catch (e) {
      console.warn(`async hook ${h.name} failed:`, e);
    } finally {
      clearTimeout(timer);
    }
  }
  return { body: current, active };
}

// ---- Middleware runner helpers ----

export class RejectError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function makeMiddlewareCtx(options: AnyObj, extra: AnyObj) {
  const ctx: AnyObj = {
    state: {},
    options,
    ...extra,
    reject: (status = 403, message = "Rejected by middleware") => {
      throw new RejectError(
        typeof status === "number" ? status : 403,
        String(message ?? "Rejected"),
      );
    },
  };
  return ctx;
}

export async function runMwHook<T>(
  fn: AnyFn | undefined,
  args: any[],
  timeoutMs: number,
  fallback: T,
): Promise<T> {
  if (!fn) return fallback;
  try {
    const r = await Promise.race([
      Promise.resolve(fn(...args)),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("middleware timeout")), timeoutMs),
      ),
    ]);
    return (r === undefined ? fallback : r) as T;
  } catch (e) {
    if (e instanceof RejectError) throw e;
    console.warn("middleware hook error:", e);
    return fallback;
  }
}

export function redactedMwEnabled(settings: { enabled: boolean }): boolean {
  return Boolean(settings?.enabled);
}
