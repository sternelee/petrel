import { Hono } from "hono";
import { cors } from "hono/cors";
import { adminApp } from "./routes/admin";
import { mcpApp } from "./mcp/server";
import { runScheduledCheckins } from "./checkin";
import dashboardHtmlRoutes from "./routes/dashboard";
import {
  authenticateGateway,
  errorBody,
  handleGatewayRequest,
} from "./gateway/executor";
import { effectiveProviders } from "./gateway/router";
import { handleMediaRequest, handleVideoRequest } from "./gateway/media";
import { MEDIA_ENDPOINTS } from "./models/media-endpoints";
import { getPluginRuntime, collectPluginQuotas } from "./plugins/runtime";
import {
  listGatewayKeys,
  listKeys,
  listGroups,
  usageRecent,
  usageSummary,
} from "./db/store";
import { fingerprintSync, matchPattern } from "./gateway/router";
import { PROVIDER_PRESETS } from "./providers-presets";
import { classifyModel, isFreeModel, modelKindMeta, modelKindOf } from "./models/catalog";
import { modelServesMediaKind } from "./models/openrouter-media";
import { apiCacheMiddleware } from "./cache";
import type { Protocol } from "./types";

type AnyObj = Record<string, any>;

const app = new Hono<{ Bindings: Env }>();

app.use(
  "/v1/*",
  cors({
    origin: "*",
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Api-Key",
      "X-Goog-Api-Key",
      "Anthropic-Version",
      "Anthropic-Beta",
      "X-Petrel-Account",
    ],
    allowMethods: ["GET", "POST", "OPTIONS"],
  }),
);

app.get("/", (c) =>
  c.json({
    name: "petrel",
    description: "Cloudflare Workers LLM gateway",
    apis: [
      "/v1/chat/completions",
      "/v1/responses",
      "/v1/messages",
      "/v1beta/models/:model:streamGenerateContent",
      "/v1/images/generations",
      "/v1/images/edits",
      "/v1/embeddings",
      "/v1/audio/transcriptions",
      "/v1/audio/translations",
      "/v1/audio/speech",
      "/v1/rerank",
      "/v1/videos",
      "/v1/videos/:id",
      "/v1/videos/:id/content",
      "/v1/models",
      "/admin",
    ],
  }),
);
app.get("/healthz", (c) => c.json({ ok: true }));
app.route("/admin", dashboardHtmlRoutes);


app.use(
  "/mcp/*",
  cors({
    origin: "*",
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Api-Key",
      "Mcp-Session-Id",
      "Mcp-Protocol-Version",
      "Last-Event-ID",
    ],
    exposeHeaders: ["Mcp-Session-Id"],
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  }),
);
app.route("/mcp", mcpApp);
// Short-lived server-side cache for read-only GET routes (cuts view-switch latency; mutations clear it)
app.use("/api/*", apiCacheMiddleware);
app.route("/api", adminApp);

async function parseJson(c: any): Promise<AnyObj | Response> {
  try {
    return await c.req.json();
  } catch {
    return c.json(
      { error: { message: "Request body must be valid JSON" } },
      400,
    );
  }
}

function execCtxOf(c: any) {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

async function runGateway(
  c: any,
  protocol: Protocol,
  body: AnyObj,
  path: string,
  geminiStreamOverride?: boolean,
) {
  const res = await handleGatewayRequest({
    protocol,
    body,
    env: c.env,
    headers: c.req.raw.headers,
    url: new URL(c.req.url),
    path,
    executionCtx: execCtxOf(c),
    geminiStreamOverride,
  });
  return res;
}

app.post("/v1/chat/completions", async (c) => {
  const b = await parseJson(c);
  if (b instanceof Response) return b;
  return runGateway(c, "chat", b, "/v1/chat/completions");
});

app.post("/v1/responses", async (c) => {
  const b = await parseJson(c);
  if (b instanceof Response) return b;
  return runGateway(c, "responses", b, "/v1/responses");
});

app.post("/v1/messages", async (c) => {
  const b = await parseJson(c);
  if (b instanceof Response) return b;
  return runGateway(c, "anthropic", b, "/v1/messages");
});

app.post("/v1/messages/count_tokens", async (c) => {
  const b = await parseJson(c);
  if (b instanceof Response) return b;
  const chars =
    JSON.stringify(b.messages || []).length + String(b.system || "").length;
  return c.json({ input_tokens: Math.max(1, Math.ceil(chars / 4)) });
});

// Gemini native endpoints: /v1beta/models/<model>:generateContent or :streamGenerateContent
const handleGemini = async (c: any) => {
  const b = await parseJson(c);
  if (b instanceof Response) return b;
  const idx = c.req.path.indexOf("/models/");
  const tail = decodeURIComponent(c.req.path.slice(idx + "/models/".length));
  const colon = tail.lastIndexOf(":");
  const modelName = colon > 0 ? tail.slice(0, colon) : tail;
  const action = colon > 0 ? tail.slice(colon + 1) : "generateContent";
  const isStream = action.startsWith("streamGenerateContent");
  b.model = modelName;
  return runGateway(c, "gemini", b, c.req.path, isStream);
};
// Media & retrieval endpoints (image / embedding / speech / transcription / rerank)
const mediaHandler = async (c: any) => {
  const raw = new Uint8Array(await c.req.arrayBuffer());
  const ct = c.req.header("content-type") || "";
  let executionCtx: any;
  try { executionCtx = c.executionCtx } catch {}
  return handleMediaRequest({
    env: c.env,
    path: c.req.path,
    headers: c.req.raw.headers,
    url: new URL(c.req.url),
    rawBody: raw,
    contentType: ct,
    executionCtx,
  });
};
for (const ep of MEDIA_ENDPOINTS) {
  app.post("/v1" + ep.publicPath, mediaHandler);
  app.post(ep.publicPath, mediaHandler);
}
const videoHandler = async (c: any) => {
  const raw = new Uint8Array(await c.req.arrayBuffer());
  let executionCtx: any;
  try { executionCtx = c.executionCtx } catch {}
  return handleVideoRequest({
    env: c.env,
    method: c.req.method,
    path: c.req.path,
    headers: c.req.raw.headers,
    url: new URL(c.req.url),
    rawBody: raw,
    contentType: c.req.header("content-type") || "",
    executionCtx,
  });
};
app.post("/v1/videos", videoHandler);
app.get("/v1/videos/:id/content", videoHandler);
app.get("/v1/videos/:id", videoHandler);
app.post("/v1beta/models/*", handleGemini);
app.post("/v1/models/*", (c) => {
  // Only route Gemini model paths with :action here; OpenAI model detail is GET.
  if (!c.req.path.includes(":"))
    return c.json(
      { error: { message: "Not a Gemini generateContent path" } },
      404,
    );
  return handleGemini(c);
});

async function requireGateway(c: any) {
  try {
    return await authenticateGateway(
      c.env.DB,
      c.env,
      c.req.raw.headers,
      new URL(c.req.url),
    );
  } catch {
    return null;
  }
}

// Model list
app.use("/v1/models", apiCacheMiddleware);
app.use("/v1/models/*", apiCacheMiddleware);
app.get("/v1/models", async (c) => {
  let gwAuth;
  try {
    gwAuth = await authenticateGateway(
      c.env.DB,
      c.env,
      c.req.raw.headers,
      new URL(c.req.url),
    );
  } catch {
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  }
  const db = c.env.DB;
  const rt = await getPluginRuntime(db);
  const { all } = await effectiveProviders(db, rt);
  const allowed = gwAuth.gatewayKey?.models || [];
  const kindQuery = (c.req.query("kind") || "").trim().toLowerCase();
  const listAll = kindQuery === "all";
  const wantKind = kindQuery && kindQuery !== "all" && kindQuery !== "chat" ? kindQuery : undefined;
  // magpie lists chat models by default; media models (image/video/speech/transcription/embedding/rerank) via ?kind=…
  const chatOnly = !listAll && !wantKind;
  const data: AnyObj[] = [];
  const groups = await listGroups(db);
  const unlistedByGroup = new Set<string>();
  for (const g of groups) if (g.enabled && g.options?.unlists) for (const m of g.models || []) if (!m.startsWith('group/')) unlistedByGroup.add(m);
  for (const p of all) {
    if (!p.enabled || p.options?.onlyGroups) continue;
    for (const m of p.models) {
      if (m.disabled) continue;
      const id = `${p.id}/${m.id}`;
      if (unlistedByGroup.has(id)) continue;
      if (allowed.length && !allowed.some((pat) => matchPattern(pat, id)))
        continue;
      const mk = modelKindOf(m);
      if (wantKind) {
        // image lists also include chat models that output images (e.g. OpenRouter gemini-*-image)
        const ok = wantKind === "image" ? modelServesMediaKind(m, "image") : mk === wantKind;
        if (!ok) continue;
      }
      if (chatOnly && mk !== "") continue;
      data.push(modelRow(id, m.name || m.id, m, p.id));
    }
  }
  for (const g of wantKind ? [] : groups) {
    if (!g.enabled) continue;
    const listed = String(g.options?.listedAs || '').trim();
    data.push({
      id: `group/${listed || g.id}`,
      object: "model",
      created: Math.floor(g.created_at / 1000),
      owned_by: "group",
      display_name: g.name,
      description: g.options?.note || undefined,
      context_window: Number(g.options?.context || 0) || undefined,
      max_output_tokens: Number(g.options?.output || 0) || undefined,
      routing: g.routing || '',
      petrel_group: true,
    });
  }
  return c.json({ object: "list", data });
});

function modelRow(id: string, name: string, m: any, providerId: string) {
  const cat = classifyModel(m)
  const kind = modelKindOf(m)
  return {
    family: cat.family,
    categories: cat.categories,
    kind: kind || undefined,
    native_endpoints: kind ? [modelKindMeta(kind).endpoint].filter(Boolean) : undefined,
    rate: Number(m.rate || 0) || undefined,
    rateWas: Number(m.rateWas || 0) || undefined,
    free: isFreeModel(m) || undefined,
    id,
    object: "model",
    created: Math.floor(Date.now() / 1000),
    owned_by: providerId,
    display_name: name,
    context_window: m.limit?.context,
    max_output_tokens: m.limit?.output,
    reasoning: Boolean(m.reasoning),
    modalities: m.modalities,
    pricing: m.cost
      ? {
          prompt: String((m.cost.input || 0) / 1e6),
          completion: String((m.cost.output || 0) / 1e6),
        }
      : undefined,
    petrel_label: m.tag,
  };
}

app.get("/v1/models/:id{.+}", async (c) => {
  const gwAuth = await requireGateway(c);
  if (!gwAuth)
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  const fullId = c.req.param("id");
  const slash = fullId.indexOf("/");
  if (slash > 0) {
    const pid = fullId.slice(0, slash);
    const mid = fullId.slice(slash + 1);
    const { all } = await effectiveProviders(
      c.env.DB,
      await getPluginRuntime(c.env.DB),
    );
    const p = all.find((x) => x.id === pid);
    const m = p?.models.find((mm) => mm.id === mid);
    if (p && m) return c.json(modelRow(fullId, m.name || m.id, m, pid));
  }
  return c.json(errorBody("chat", 404, `Model ${fullId} not found`), 404);
});

// petrel gateway introspection endpoints
app.get("/v1/petrel/accounts", async (c) => {
  const db = c.env.DB;
  try {
    await authenticateGateway(db, c.env, c.req.raw.headers, new URL(c.req.url));
  } catch {
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  }
  const rt = await getPluginRuntime(db);
  const { all } = await effectiveProviders(db, rt);
  const wantProvider = c.req.query("provider");
  const modelsMode = c.req.query("models");
  const data: AnyObj[] = [];
  for (const p of all) {
    if (wantProvider && p.id !== wantProvider) continue;
    const keys = await listKeys(db, p.id);
    for (const k of keys) {
      const id = fingerprintSync(k.secret);
      const row: AnyObj = {
        provider: p.id,
        id,
        kind: p.kind === "plugin" || k.auth_type !== "api" ? "account" : "key",
        label: k.label || id,
        on: k.enabled,
        pin: `${p.id}/${id}`,
      };
      if (modelsMode === "1")
        row.models = p.models
          .filter((m) => !m.disabled)
          .map((m) => `${p.id}/${m.id}`);
      else if (modelsMode === "full")
        row.models = p.models
          .filter((m) => !m.disabled)
          .map((m) => modelRow(`${p.id}/${m.id}`, m.name || m.id, m, p.id));
      data.push(row);
    }
  }
  return c.json({ data });
});

app.get("/v1/petrel/quotas", async (c) => {
  if (!(await requireGateway(c)))
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  const rt = await getPluginRuntime(c.env.DB);
  return c.json({
    data: await collectPluginQuotas(
      c.env.DB,
      rt,
      c.req.query("provider") || undefined,
    ),
  });
});

app.get("/v1/petrel/usage", async (c) => {
  if (!(await requireGateway(c)))
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  const db = c.env.DB;
  const period = c.req.query("period") || "today";
  const now = Date.now();
  const since =
    period === "7d"
      ? now - 7 * 864e5
      : period === "30d"
        ? now - 30 * 864e5
        : new Date().setHours(0, 0, 0, 0);
  return c.json(await usageSummary(db, since));
});

app.get("/v1/petrel/usage/requests", async (c) => {
  if (!(await requireGateway(c)))
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  return c.json({
    data: await usageRecent(c.env.DB, Number(c.req.query("limit") || 50)),
  });
});

app.get("/v1/petrel/presets", async (c) => {
  if (!(await requireGateway(c)))
    return c.json(errorBody("chat", 401, "Invalid gateway API key"), 401);
  return c.json(PROVIDER_PRESETS);
});

app.onError((err, c) => {
  console.error("unhandled error:", err);
  return c.json(
    {
      error: {
        message: err.message || "Internal server error",
        type: "internal_error",
      },
    },
    500,
  );
});

// Attach scheduled handler onto Hono default export so Cloudflare Workers cron and Hono CLI both work.
(app as any).scheduled = (
  _event: unknown,
  env: Env,
  ctx: { waitUntil(p: Promise<unknown>): void },
) => {
  ctx.waitUntil(runScheduledCheckins(env.DB).then(() => undefined));
};

// Attach scheduled handler onto Hono default export so Cloudflare Workers cron and Hono CLI both work.
(app as any).scheduled = (
  _event: unknown,
  env: Env,
  ctx: { waitUntil(p: Promise<unknown>): void },
) => {
  ctx.waitUntil(runScheduledCheckins(env.DB).then(() => undefined));
};

export default app;
