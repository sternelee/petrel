import { Hono } from "hono";
import type { Context } from "hono";
import { authenticateGateway, errorBody, HttpError } from "../gateway/executor";
import { bumpGatewayKeyUsage, ensureDb, insertUsage } from "../db/store";
import { getPluginRuntime, type PluginRuntime } from "../plugins/runtime";

type AnyObj = Record<string, any>;
const CTX_TIMEOUT_MS = 120_000; // 2 min ceiling per tool execution on Workers

// ---- Zod (v3/v4) & raw shape -> JSON Schema + validation ----

function isZod(v: any): boolean {
  return Boolean(v && typeof v === "object" && (v._def || v._zod));
}

function unwrapZod(s: any): { inner: any; optional: boolean } {
  let cur = s;
  let optional = false;
  for (let i = 0; i < 5 && cur; i++) {
    const d = cur._zod?.def || cur._def || {};
    const t = String(d.type || d.typeName || "");
    if (t.includes("Optional") || t === "optional") {
      optional = true;
      cur = d.innerType;
      continue;
    }
    if (
      t.includes("Default") ||
      t.includes("Nullable") ||
      t === "default" ||
      t === "nullable"
    ) {
      if (t !== "nullable" && t !== "Nullable") optional = optional || false;
      cur = d.innerType;
      continue;
    }
    break;
  }
  return { inner: cur, optional: optional || Boolean(s?.isOptional?.()) };
}

export function zodToJsonSchemaLite(field: any): {
  schema: AnyObj;
  optional: boolean;
} {
  if (!isZod(field)) {
    // Already a JSON schema object
    if (field && typeof field === "object" && (field.type || field.properties))
      return { schema: field, optional: !field.required };
    return { schema: {}, optional: false };
  }
  const { inner, optional } = unwrapZod(field);
  const d = inner?._zod?.def || inner?._def || {};
  const rawType = String(d.type || d.typeName || "")
    .replace(/^Zod/i, "")
    .toLowerCase();
  let schema: AnyObj = {};
  const desc = inner?.description || d.description;
  if (rawType.startsWith("string")) schema = { type: "string" };
  else if (rawType.startsWith("number") || rawType.startsWith("int"))
    schema = { type: "number" };
  else if (rawType.startsWith("boolean")) schema = { type: "boolean" };
  else if (rawType.startsWith("array"))
    schema = {
      type: "array",
      items: zodToJsonSchemaLite(d.element || d.items || {}).schema,
    };
  else if (rawType.startsWith("enum")) {
    const vals = d.values
      ? Array.isArray(d.values)
        ? d.values
        : Object.values(d.values)
      : Array.from(d.entries || []);
    schema = { enum: vals };
  } else if (rawType.startsWith("literal")) {
    schema = { const: d.value ?? d.values?.[0] };
  } else if (rawType.startsWith("object")) {
    const shape =
      typeof d.shape === "function" ? d.shape() : inner?.shape || {};
    schema = buildObjectSchema(shape).inputSchema;
  }
  if (desc && schema.type !== "object") schema.description = desc;
  else if (desc && !schema.description) schema.description = desc;
  return { schema, optional };
}

export function buildObjectSchema(inputSchema: any): {
  inputSchema: AnyObj;
  zodFields?: Record<string, any>;
} {
  if (!inputSchema) return { inputSchema: { type: "object", properties: {} } };
  if (
    !isZod(inputSchema) &&
    typeof inputSchema === "object" &&
    inputSchema.type === "object" &&
    inputSchema.properties
  ) {
    return { inputSchema };
  }
  if (isZod(inputSchema)) {
    const d = inputSchema._zod?.def || inputSchema._def || {};
    const shape =
      typeof d.shape === "function" ? d.shape() : inputSchema.shape || {};
    return buildObjectSchema(shape);
  }
  const props: Record<string, AnyObj> = {};
  const required: string[] = [];
  const zodFields: Record<string, any> = {};
  for (const [k, v] of Object.entries(inputSchema)) {
    if (isZod(v)) {
      zodFields[k] = v;
      const conv = zodToJsonSchemaLite(v);
      props[k] = conv.schema;
      if (!conv.optional) required.push(k);
    } else if (v && typeof v === "object" && (v as AnyObj).type) {
      props[k] = v as AnyObj;
      if (!(v as AnyObj).nullable) required.push(k);
    }
  }
  const out: AnyObj = { type: "object", properties: props };
  if (required.length) out.required = required;
  return {
    inputSchema: out,
    zodFields: Object.keys(zodFields).length ? zodFields : undefined,
  };
}

export function validateToolArgs(
  inputSchema: any,
  args: AnyObj,
): string | null {
  const { inputSchema: json, zodFields } = buildObjectSchema(inputSchema);
  if (!args || typeof args !== "object" || Array.isArray(args))
    return "Arguments must be a JSON object";
  for (const req of json.required || []) {
    if (args[req] === undefined || args[req] === null)
      return `Missing required parameter: ${req}`;
  }
  for (const [k, prop] of Object.entries(json.properties || {})) {
    const val = args[k];
    if (val === undefined || val === null) continue;
    if (zodFields?.[k]?.safeParse) {
      const r = zodFields[k].safeParse(val);
      if (!r.success) {
        const issue = r.error?.issues?.[0] || r.error?.errors?.[0];
        return `Invalid parameter "${k}": ${issue?.message || "invalid value"}`;
      }
      continue;
    }
    const t = (prop as AnyObj).type;
    if (t === "string" && typeof val !== "string")
      return `Invalid parameter "${k}": expected string`;
    if (t === "number" && (typeof val !== "number" || Number.isNaN(val)))
      return `Invalid parameter "${k}": expected number`;
    if (t === "boolean" && typeof val !== "boolean")
      return `Invalid parameter "${k}": expected boolean`;
    if (t === "array" && !Array.isArray(val))
      return `Invalid parameter "${k}": expected array`;
    if (t === "object" && (typeof val !== "object" || Array.isArray(val)))
      return `Invalid parameter "${k}": expected object`;
    if ((prop as AnyObj).enum && !(prop as AnyObj).enum.includes(val))
      return `Invalid parameter "${k}": must be one of ${(prop as AnyObj).enum.join(", ")}`;
  }
  return null;
}

// ---- Tools registry & execution ----

interface ListedTool {
  name: string;
  description: string;
  def: AnyObj;
}

export function collectTools(rt: PluginRuntime): Map<string, ListedTool> {
  const map = new Map<string, ListedTool>();
  for (const t of rt.tools) {
    const pubName = `${t.plugin}_${t.name}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    map.set(pubName, {
      name: pubName,
      description: String(t.def?.description || `${t.plugin} tool ${t.name}`),
      def: t.def,
    });
  }
  return map;
}

function toMcpContent(result: any): AnyObj {
  if (result === null || result === undefined)
    return { content: [{ type: "text", text: "" }] };
  if (typeof result === "string")
    return { content: [{ type: "text", text: result }] };
  if (typeof result === "object") {
    // { output, content?: MCP blocks } or OpenCode tool result
    const textPart =
      result.output !== undefined
        ? String(result.output)
        : JSON.stringify(result);
    if (
      Array.isArray(result.content) &&
      result.content.some((b: AnyObj) => b?.type === "image")
    ) {
      const blocks: AnyObj[] = [];
      if (textPart) blocks.push({ type: "text", text: textPart });
      for (const b of result.content) {
        if (b?.type === "image")
          blocks.push({
            type: "image",
            data: b.data,
            mimeType: b.mimeType || "image/png",
          });
        else if (b?.type === "text")
          blocks.push({ type: "text", text: String(b.text || "") });
      }
      return { content: blocks };
    }
    if (Array.isArray(result.content)) return { content: result.content };
    if (result.type === "text" && result.text !== undefined)
      return { content: [{ type: "text", text: String(result.text) }] };
    return { content: [{ type: "text", text: textPart }] };
  }
  return { content: [{ type: "text", text: String(result) }] };
}

async function executeListedTool(
  db: D1Database,
  tool: ListedTool,
  args: AnyObj,
  agent: string,
  callerSessionId?: string,
): Promise<AnyObj> {
  const inputSchema = tool.def.args;
  const invalid = validateToolArgs(inputSchema, args || {});
  if (invalid)
    return { content: [{ type: "text", text: invalid }], isError: true };

  const ac = new AbortController();
  const timer = setTimeout(
    () => ac.abort("Tool execution timed out"),
    CTX_TIMEOUT_MS,
  );
  const started = Date.now();
  try {
    const ctx = {
      agent,
      sessionID: callerSessionId || "",
      messageID: crypto.randomUUID(),
      abort: ac.signal,
      signal: ac.signal,
    };
    const res = await Promise.race([
      Promise.resolve(tool.def.execute(args || {}, ctx)),
      new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(new Error(`Tool timed out after ${CTX_TIMEOUT_MS / 1000}s`)),
          CTX_TIMEOUT_MS + 50,
        ),
      ),
    ]);
    return { ...toMcpContent(res), isError: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { content: [{ type: "text", text: msg }], isError: true };
  } finally {
    clearTimeout(timer);
    void started;
  }
}

// ---- JSON-RPC 2.0 dispatcher ----

export async function handleMcpPayload(
  db: D1Database,
  rt: PluginRuntime,
  body: any,
  agent: string,
  gatewayKeyId = "",
): Promise<{ status: number; responses: AnyObj[]; sessionId?: string }> {
  const items = Array.isArray(body) ? body : [body];
  const responses: AnyObj[] = [];
  const tools = collectTools(rt);

  for (const req of items) {
    if (!req || typeof req !== "object" || typeof req.method !== "string") {
      responses.push({
        jsonrpc: "2.0",
        id: req?.id ?? null,
        error: { code: -32600, message: "Invalid Request" },
      });
      continue;
    }
    const isNotification = req.id === undefined || req.id === null;
    const reply = (result: AnyObj) => {
      if (!isNotification)
        responses.push({ jsonrpc: "2.0", id: req.id, result });
    };
    const rpcError = (code: number, message: string) => {
      if (!isNotification)
        responses.push({
          jsonrpc: "2.0",
          id: req.id,
          error: { code, message },
        });
    };

    if (req.method === "initialize") {
      reply({
        protocolVersion: req.params?.protocolVersion || "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "petrel-tools", version: "1.0.0" },
      });
    } else if (req.method === "ping") {
      reply({});
    } else if (req.method === "tools/list") {
      reply({
        tools: [...tools.values()].map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: buildObjectSchema(t.def.args).inputSchema,
        })),
      });
    } else if (req.method === "tools/call") {
      const pubName = String(req.params?.name || "");
      const tool = tools.get(pubName);
      if (!tool) {
        rpcError(-32602, `Unknown tool: ${pubName}`);
        continue;
      }
      const started = Date.now();
      const args = req.params?.arguments || {};
      const res = await executeListedTool(db, tool, args, agent);
      responses.push({ jsonrpc: "2.0", id: req.id, result: res });
      // Record tool call usage (best-effort in background via caller)
      await insertUsage(db, {
        ts: Date.now(),
        gateway_key_id: gatewayKeyId,
        provider_id: "mcp-tools",
        key_id: "",
        account_label: "",
        model: `tool/${pubName}`,
        requested_model: pubName,
        protocol: "mcp",
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        cost: 0,
        ms: Date.now() - started,
        ttft_ms: 0,
        status: res.isError ? 500 : 200,
        error_type: res.isError ? "tool_error" : "",
        redacted: 0,
        stream: 0,
      }).catch(() => {});
      if (gatewayKeyId)
        await bumpGatewayKeyUsage(db, gatewayKeyId, 0).catch(() => {});
    } else if (req.method.startsWith("notifications/")) {
      // Notifications need no response
    } else {
      rpcError(-32601, `Method not found: ${req.method}`);
    }
  }
  return { status: responses.length ? 200 : 202, responses };
}

function jsonOrSse(
  c: Context,
  payload: unknown,
  status = 200,
  sessionId?: string,
): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  if (status === 202 || payload === undefined)
    return new Response(null, {
      status: status as number,
      headers: sessionId ? { "Mcp-Session-Id": sessionId } : undefined,
    });
  const accept = c.req.header("accept") || "";
  if (
    accept.includes("text/event-stream") &&
    !accept.includes("application/json")
  ) {
    const arr = Array.isArray(payload) ? payload : [payload];
    const sse = arr
      .map((p) => `event: message\ndata: ${JSON.stringify(p)}\n\n`)
      .join("");
    return new Response(sse, {
      status,
      headers: {
        "content-type": "text/event-stream",
        ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
      },
    });
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function sseResponse(
  stream: ReadableStream<Uint8Array>,
  sessionId?: string,
): Response {
  const headers: Record<string, string> = {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  return new Response(stream, { headers });
}

// Build the /mcp Hono sub-app (mounted at /mcp in index.ts)
export const mcpApp = new Hono<{ Bindings: Env }>();

// MCP auth middleware: gateway key (Bearer / x-api-key / ?key=), incl. for SSE GET which often cannot send headers.
mcpApp.use("*", async (c, next) => {
  try {
    await authenticateGateway(
      c.env.DB,
      c.env,
      c.req.raw.headers,
      new URL(c.req.url),
    );
    return next();
  } catch (e) {
    const msg = e instanceof HttpError ? e.message : "Unauthorized";
    return c.json(errorBody("chat", 401, msg), 401);
  }
});

// ---- Streamable HTTP transport (single endpoint /mcp/petrel/tools, plus /mcp root alias) ----

async function streamablePost(c: Context) {
  const body = await c.req.json().catch(() => null);
  if (body === null)
    return c.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      400,
    );
  const rt = await getPluginRuntime(c.env.DB);
  const url = new URL(c.req.url);
  const agent = c.req.header("user-agent") || "mcp-client";
  const gwAuth = await authenticateGateway(
    c.env.DB,
    c.env,
    c.req.raw.headers,
    new URL(c.req.url),
  ).catch(() => null);
  const r = await handleMcpPayload(
    c.env.DB,
    rt,
    body,
    agent,
    gwAuth?.gatewayKey?.id || "",
  );
  const sid =
    c.req.header("mcp-session-id") ||
    (Array.isArray(body)
      ? undefined
      : (body as AnyObj)?.method === "initialize"
        ? crypto.randomUUID()
        : undefined);
  void url;
  return jsonOrSse(
    c,
    r.responses.length === 1 ? r.responses[0] : r.responses,
    r.status,
    sid,
  );
}

for (const base of ["/petrel/tools", "/tools"]) {
  mcpApp.post(base, streamablePost);
  mcpApp.delete(base, (c) => c.json({ ok: true }));
  // Streamable HTTP server-initiated SSE channel: keep-alive stream with periodic ping.
  mcpApp.get(base, (c) => {
    const enc = new TextEncoder();
    let timer: ReturnType<typeof setInterval> | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        try {
          ctrl.enqueue(enc.encode(": petrel mcp stream\n\n"));
        } catch {
          return;
        }
        let ticks = 0;
        timer = setInterval(() => {
          ticks++;
          try {
            ctrl.enqueue(
              enc.encode(
                ticks % 3 === 0
                  ? 'data: {"jsonrpc":"2.0","method":"ping"}\n\n'
                  : ": ping\n\n",
              ),
            );
            if (ticks > 150 && timer !== undefined) {
              clearInterval(timer!);
              ctrl.close();
            } // close after ~10 min so client can reconnect cleanly
          } catch {
            if (timer !== undefined) clearInterval(timer!);
          }
        }, 4000);
      },
      cancel() {
        if (timer) clearInterval(timer);
      },
    });
    return sseResponse(stream, c.req.header("mcp-session-id") || undefined);
  });
}

// ---- Legacy HTTP+SSE transport: GET /petrel/tools/sse + POST /petrel/tools/messages ----

async function legacySseGet(c: Context) {
  const db = c.env.DB;
  await ensureDb(db);
  const sessionId = crypto.randomUUID().replace(/-/g, "");
  const now = Date.now();
  // Clean outbox rows older than 15 minutes
  await db
    .prepare("DELETE FROM mcp_outbox WHERE created_at < ?")
    .bind(now - 15 * 60 * 1000)
    .run()
    .catch(() => {});

  const origin = new URL(c.req.url).origin;
  const keyParam = new URL(c.req.url).searchParams.get("key");
  let endpoint = `${origin}/mcp/petrel/tools/messages?sessionId=${sessionId}`;
  if (keyParam) endpoint += `&key=${encodeURIComponent(keyParam)}`;

  const enc = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          ctrl.enqueue(enc.encode(chunk));
        } catch {
          closed = true;
        }
      };
      safeEnqueue(`event: endpoint\ndata: ${endpoint}\n\n`);

      const pump = async () => {
        let sincePing = Date.now();
        while (!closed) {
          await new Promise((r) => setTimeout(r, 600));
          if (closed) break;
          try {
            const res = await (db as D1Database)
              .prepare(
                "SELECT id, payload FROM mcp_outbox WHERE session_id = ? ORDER BY id ASC LIMIT 20",
              )
              .bind(sessionId)
              .all<{ id: number; payload: string }>();
            const results = res.results;
            if (results?.length) {
              for (const row of results)
                safeEnqueue(`event: message\ndata: ${row.payload}\n\n`);
              const maxId = results[results.length - 1].id;
              await db
                .prepare(
                  "DELETE FROM mcp_outbox WHERE session_id = ? AND id <= ?",
                )
                .bind(sessionId, maxId)
                .run()
                .catch(() => {});
            } else if (Date.now() - sincePing > 12000) {
              safeEnqueue(": keep-alive\n\n");
              sincePing = Date.now();
            }
          } catch {
            // transient D1 read error: keep loop going unless cancelled
          }
        }
        try {
          ctrl.close();
        } catch {}
      };
      const exec = (() => {
        try {
          return c.executionCtx;
        } catch {
          return undefined;
        }
      })();
      const task = pump();
      if (exec) exec.waitUntil(task);
      else task.catch(() => {});
    },
    cancel() {
      closed = true;
    },
  });
  return sseResponse(stream);
}

async function legacyMessagesPost(c: Context) {
  const url = new URL(c.req.url);
  const sessionId = url.searchParams.get("sessionId");
  if (!sessionId || !/^[a-zA-Z0-9]+$/.test(sessionId))
    return c.json({ error: { message: "Missing or invalid sessionId" } }, 400);
  const body = await c.req.json().catch(() => null);
  if (body === null)
    return c.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      400,
    );
  const rt = await getPluginRuntime(c.env.DB);
  const gwAuth = await authenticateGateway(
    c.env.DB,
    c.env,
    c.req.raw.headers,
    url,
  ).catch(() => null);
  const r = await handleMcpPayload(
    c.env.DB,
    rt,
    body,
    c.req.header("user-agent") || "mcp-client",
    gwAuth?.gatewayKey?.id || "",
  );
  await ensureDb(c.env.DB);
  if (r.responses.length) {
    await c.env.DB.batch(
      r.responses.map((p) =>
        c.env.DB.prepare(
          "INSERT INTO mcp_outbox (session_id, payload, created_at) VALUES (?,?,?)",
        ).bind(sessionId, JSON.stringify(p), Date.now()),
      ),
    );
  }
  return new Response("Accepted", { status: 202 });
}

mcpApp.get("/petrel/tools/sse", legacySseGet);
mcpApp.post("/petrel/tools/messages", legacyMessagesPost);
