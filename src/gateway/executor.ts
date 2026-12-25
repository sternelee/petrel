import {
  bumpGatewayKeyUsage,
  getSetting,
  insertUsage,
  listGatewayKeys,
  sha256Hex,
  updateKey,
  DEFAULT_REDACT_SETTINGS,
} from "../db/store";
import type {
  CanonEvent,
  GatewayKeyRow,
  IRRequest,
  IRResponse,
  Protocol,
  RedactSettings,
  UsageRow,
} from "../types";
import {
  aggregateEvents,
  buildClientResponse,
  buildUpstreamBody,
  canonToClientEvent,
  clientEventBackToCanon,
  clientEventToWire,
  parseProtocolBody,
  parseUpstreamResponse,
  UpstreamStreamParser,
  upstreamPath,
  upstreamProtocolFor,
  ClientStreamEncoder,
  modelWire
} from "./protocols";
import { Masker } from "./redact";
import {
  adaptClaudeSubscriptionBody,
  adaptCodexBody,
  claudeModelHeaders,
  codexModelHeaders,
  ensureSubscriptionAuth,
} from "../models/subscription-oauth";
import { hashSessionSeed, matchPattern, noteDrainSuccess, recordSeatMetrics, rememberAffinity, resolveCandidates, type Seat } from "./router";
import { modelKindOf } from "../models/catalog";
import {
  getPluginRuntime,
  makeMiddlewareCtx,
  preparePluginRequest,
  RejectError,
  runAsyncRequestHooks,
  runMwHook,
  runPluginUsageHooks,
  type PluginRuntime,
} from "../plugins/runtime";

type AnyObj = Record<string, any>;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public type = "invalid_request_error",
  ) {
    super(message);
  }
}

export function errorBody(
  protocol: Protocol,
  status: number,
  message: string,
  type = "invalid_request_error",
): AnyObj {
  if (protocol === "anthropic")
    return {
      type: "error",
      error: {
        type:
          status === 429
            ? "rate_limit_error"
            : status >= 500
              ? "api_error"
              : "invalid_request_error",
        message,
      },
    };
  if (protocol === "responses")
    return { error: { message, type, code: status } };
  return { error: { message, type, code: status } };
}

export function extractToken(headers: Headers, url: URL): string {
  const auth = headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return (
    headers.get("x-api-key") ||
    headers.get("x-goog-api-key") ||
    url.searchParams.get("key") ||
    ""
  );
}

export interface GatewayAuth {
  gatewayKey: GatewayKeyRow | null;
  isAdmin: boolean;
  token: string;
}

export async function authenticateGateway(
  db: D1Database,
  env: Env,
  headers: Headers,
  url: URL,
): Promise<GatewayAuth> {
  const token = extractToken(headers, url);
  const keys = await listGatewayKeys(db);
  const tokenHash = token ? await sha256Hex(token) : "";
  if (token && env.ADMIN_TOKEN && token === env.ADMIN_TOKEN)
    return { gatewayKey: null, isAdmin: true, token };
  if (keys.length > 0) {
    const found = keys.find((k) => k.token_hash === tokenHash && k.enabled);
    if (!found) throw new HttpError(401, "Invalid or missing gateway API key");
    return { gatewayKey: found, isAdmin: false, token };
  }
  // No gateway keys configured yet: accept petrel default or ADMIN_TOKEN.
  const expected = (env as any).PETREL_GATEWAY_KEY || "petrel";
  if (token && token === expected)
    return { gatewayKey: null, isAdmin: false, token };
  throw new HttpError(
    401,
    'Invalid gateway API key (set gateway keys in management API or use "petrel")',
  );
}

export function checkKeyModelAllowed(gk: GatewayKeyRow | null, model: string): void {
  if (!gk || !gk.models.length) return;
  if (!gk.models.some((p) => matchPattern(p, model)))
    throw new HttpError(
      403,
      `Model ${model} is not allowed for this gateway key`,
    );
}

const rpmBuckets = new Map<string, { count: number; minute: number }>();

export function checkRateAndQuota(gk: GatewayKeyRow | null): void {
  if (!gk) return;
  if (gk.quota_tokens > 0 && gk.used_tokens >= gk.quota_tokens)
    throw new HttpError(
      429,
      "Gateway key token quota exhausted",
      "rate_limit_error",
    );
  if (gk.rate_limit_rpm > 0) {
    const minute = Math.floor(Date.now() / 60000);
    const cur = rpmBuckets.get(gk.id);
    const next =
      cur && cur.minute === minute
        ? { ...cur, count: cur.count + 1 }
        : { minute, count: 1 };
    rpmBuckets.set(gk.id, next);
    if (next.count > gk.rate_limit_rpm)
      throw new HttpError(
        429,
        "Gateway key RPM limit exceeded",
        "rate_limit_error",
      );
  }
}

export interface HandleGatewayOptions {
  protocol: Protocol;
  body: AnyObj;
  env: Env;
  headers: Headers;
  url: URL;
  path: string;
  executionCtx?: { waitUntil(p: Promise<unknown>): void };
  geminiStreamOverride?: boolean;
}

function getCaller(headers: Headers): {
  agent: string;
  name: string;
  via: string[];
} {
  const ua = headers.get("user-agent") || "";
  const agent = ua.includes("claude-cli")
    ? "claude"
    : ua.includes("codex")
      ? "codex"
      : ua.split("/")[0] || "unknown";
  return { agent, name: ua || agent, via: [] };
}

function providerTargetProtocol(provider: Seat["provider"], model: Seat["model"]) {
  const w = modelWire(model)
  return upstreamProtocolFor(w.npm || provider.npm || undefined, provider.kind === "chat" ? undefined : provider.kind)
}

export function computeCost(
  model: Seat["model"] | undefined,
  u: { input: number; output: number; cacheRead?: number; cacheWrite?: number },
): number {
  const c = model?.cost as AnyObj | undefined;
  if (!c) return 0;
  return (
    ((u.input || 0) * (c.input || 0) +
      (u.output || 0) * (c.output || 0) +
      (u.cacheRead || 0) * (c.cache_read || 0) +
      (u.cacheWrite || 0) * (c.cache_write || 0)) /
    1_000_000
  );
}

export async function handleGatewayRequest(
  opts: HandleGatewayOptions,
): Promise<Response> {
  const { db } = { db: opts.env.DB };
  const P = opts.protocol;
  let gwAuth: GatewayAuth;
  try {
    gwAuth = await authenticateGateway(db, opts.env, opts.headers, opts.url);
    checkKeyModelAllowed(gwAuth.gatewayKey, String(opts.body.model || ""));
    checkRateAndQuota(gwAuth.gatewayKey);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 401;
    return jsonResponse(
      errorBody(P, status, e instanceof Error ? e.message : String(e)),
      status,
    );
  }

  const rt = await getPluginRuntime(db);
  const caller = getCaller(opts.headers);
  const startTime = Date.now();
  let stream = Boolean(opts.body.stream) || Boolean(opts.geminiStreamOverride);
  if (opts.geminiStreamOverride !== undefined) opts.body.stream = stream;
  const originalModel = String(opts.body.model || "");

  try {
    // 1) Async gateway request hooks (before middleware, matching plugin hook order)
    let activeAsync = rt.asyncHooks;
    if (rt.asyncHooks.length) {
      const r = await runAsyncRequestHooks(rt, opts.body, {
        protocol: P,
        model: originalModel,
        stream,
        path: opts.path,
        agent: caller.agent,
        caller,
        key: gwAuth.gatewayKey
          ? { id: gwAuth.gatewayKey.id, name: gwAuth.gatewayKey.name }
          : undefined,
      });
      opts.body = r.body;
      activeAsync = r.active;
      stream = Boolean(opts.body.stream) || Boolean(opts.geminiStreamOverride);
    }

    // 2) Middleware onRequest (client protocol format)
    let mwBody = structuredClone(opts.body);
    for (const mw of rt.middleware) {
      if (!mw.hooks.onRequest) continue;
      const ctx = makeMiddlewareCtx(mw.options, {
        protocol: P,
        model: mwBody.model,
        stream,
        path: opts.path,
        agent: caller.agent,
        caller,
      });
      const res = await runMwHook<AnyObj>(
        mw.hooks.onRequest,
        [mwBody, ctx],
        15000,
        mwBody,
      );
      if (res && typeof res === "object") mwBody = res;
    }
    stream = Boolean(mwBody.stream) || Boolean(opts.geminiStreamOverride);
    mwBody.stream = stream;

    // 3) Route resolution first (group policies such as redact/firstToken/affinity affect downstream steps)
    const requestedModel = String(mwBody.model || originalModel);
    const pinRaw = opts.headers.get("x-petrel-account") || undefined;
    let pin: string | undefined;
    if (pinRaw) {
      try { pin = decodeURIComponent(pinRaw); } catch { pin = pinRaw; }
    }
    const estTokens = Math.ceil(JSON.stringify(mwBody.messages || mwBody.input || "").length / 4) + (typeof mwBody.system === 'string' ? Math.ceil(mwBody.system.length / 4) : 0);
    const bodyJson = JSON.stringify(mwBody);
    const hasImages = /"type"\s*:\s*"(?:image|image_url|input_image)"|data:image\//i.test(bodyJson);

    const explicitSession = opts.headers.get('x-session-id') || opts.headers.get('session-id') || opts.headers.get('x-conversation-id') || opts.headers.get('x-codex-parent-thread-id');
    const msgsArr = Array.isArray(mwBody.messages) ? mwBody.messages : Array.isArray(mwBody.input) ? mwBody.input : [];
    const firstUser = msgsArr.find((m: AnyObj) => m?.role === 'user');
    const sysPart = typeof mwBody.system === 'string' ? mwBody.system : typeof mwBody.instructions === 'string' ? mwBody.instructions : '';
    const sessionSeed = String(explicitSession || hashSessionSeed(sysPart.slice(0, 1500) + '|' + JSON.stringify(firstUser?.content ?? firstUser ?? '').slice(0, 2000)));
    const kv = ((opts.env as any).KV || undefined) as KVNamespace | undefined;

    let resolved = await resolveCandidates(db, rt, requestedModel, {
      pin,
      allowedModels: gwAuth.gatewayKey?.models,
      estTokens,
      hasImages,
      callerAgent: caller.agent,
      kv,
      sessionSeed,
    });
    // Media/retrieval models (image, video, speech, transcription, embedding, rerank) are not chat models.
    resolved.seats = resolved.seats.filter((s) => modelKindOf(s.model) === '');
    if (resolved.affinityMissing) {
      const msg = 'The account bound to this conversation is no longer available and group affinity is Strict with noReroute; please start a new conversation.';
      await recordUsage(db, opts, gwAuth, requestedModel, '', '', null, 0, 0, 0, 0, startTime, startTime, 409, 'group_no_reroute', false, stream);
      return jsonResponse(errorBody(P, 409, msg, 'invalid_request_error'), 409);
    }

    checkKeyModelAllowed(gwAuth.gatewayKey, requestedModel);
    if (!resolved.seats.length) {
      const msg = `No available provider/account for model "${requestedModel}". Add a provider & API key, or check routing groups and account cooldowns.`;
      await recordUsage(
        db,
        opts,
        gwAuth,
        requestedModel,
        "",
        "",
        null,
        0,
        0,
        0,
        0,
        startTime,
        startTime,
        404,
        "no_available_candidate",
        false,
        stream,
      );
      return jsonResponse(errorBody(P, 404, msg, "model_not_found"), 404);
    }

    const redactSettings = await getSetting<RedactSettings>(db, "redact_settings", DEFAULT_REDACT_SETTINGS);
    const groupRedact = String(resolved.group?.options?.redact || '');
    const masker = groupRedact === 'off'
      ? new Masker({ ...redactSettings, enabled: false, words: [], rules: [] }, false)
      : new Masker(redactSettings, Boolean(gwAuth.gatewayKey?.redact) || groupRedact === 'on');

    const grp = resolved.group;
    const grpPatienceSec = Number(grp?.options?.patience || 0);
    const patienceDeadline = grpPatienceSec > 0 ? Date.now() + grpPatienceSec * 1000 : 0;
    const kvNs = ((opts.env as any).KV || undefined) as KVNamespace | undefined;
    const noteGroupSuccess = (seat: Seat, ttftMs: number) => {
      recordSeatMetrics(seat.keyId, { ttftMs });
      if (grp) {
        noteDrainSuccess(grp.id, seat.keyId);
        if (resolved.affinityKey && String(grp.options?.affinity || '') !== 'off') {
          const ttl = ['session', 'strict'].includes(String(grp.options?.affinity || '')) ? 86400 : 7200;
          const p = rememberAffinity(resolved.affinityKey, seat, ttl, kvNs);
          if (opts.executionCtx) opts.executionCtx.waitUntil(p);
        }
      }
    };

    const failOverOn = (status: number) =>
      status === 401 ||
      status === 408 ||
      status === 409 ||
      status === 429 ||
      status >= 500;
    let lastError: { status: number; text: string } | null = null;
    let lastErrorTransient = false;
    let patienceRound = 0;
    while (true) {
      const roundSeats = patienceRound === 0
        ? resolved.seats
        : (await resolveCandidates(db, rt, requestedModel, { pin, allowedModels: gwAuth.gatewayKey?.models, estTokens, hasImages, includeResting: true, noAffinity: true })).seats.filter((s) => modelKindOf(s.model) === '');
      if (!roundSeats.length) break;
      for (const seat of roundSeats) {
      // onAccount middleware (can skip an account)
      if (seat.provider.kind === "plugin") {
        let skipped = false;
        for (const mw of rt.middleware) {
          if (!mw.hooks.onAccount) continue;
          const ctx = makeMiddlewareCtx(mw.options, {
            protocol: P,
            model: requestedModel,
            stream,
            path: opts.path,
            agent: caller.agent,
            caller,
          });
          const r = await runMwHook<AnyObj>(
            mw.hooks.onAccount,
            [
              {
                ref: seat.accountRef,
                provider: seat.provider.id,
                name: seat.label,
                kind: "plugin",
                model: seat.model.id,
              },
              ctx,
            ],
            15000,
            {},
          );
          if (r && r.skip) {
            skipped = true;
            break;
          }
          ctx.account = { ref: seat.accountRef };
        }
        if (skipped) continue;
      }

      // onProvider middleware per attempt (client-format body copy)
      let attemptClientBody = structuredClone(mwBody);
      for (const mw of rt.middleware) {
        if (!mw.hooks.onProvider) continue;
        const ctx = makeMiddlewareCtx(mw.options, {
          protocol: P,
          model: requestedModel,
          stream,
          path: opts.path,
          agent: caller.agent,
          caller,
          provider: {
            id: seat.provider.id,
            name: seat.provider.name,
            model: seat.model.id,
            origin: safeOrigin(seat.provider.base_url),
          },
        });
        const r = await runMwHook<AnyObj>(
          mw.hooks.onProvider,
          [attemptClientBody, ctx],
          15000,
          attemptClientBody,
        );
        if (r && typeof r === "object") attemptClientBody = r;
      }

      const ir: IRRequest = parseProtocolBody(P, attemptClientBody);
      if (grp?.options?.output && ir.max_tokens && Number(grp.options.output) > 0) ir.max_tokens = Math.min(ir.max_tokens, Number(grp.options.output));
      ir.stream = stream;
      const targetProtocol = providerTargetProtocol(seat.provider, seat.model);
      const apiModel = String(modelWire(seat.model).apiId || seat.model.id);
      ir.apiModel = apiModel;

      // Apply redaction (clone inside maskRequest)
      const maskedIR = masker.maskRequest(ir);
      const upstreamBody = buildUpstreamBody(
        maskedIR,
        targetProtocol,
        apiModel,
      );

      // Build fetch function & request URL/headers
      let outboundBody: AnyObj = upstreamBody;
      let forceStreamUpstream = false;
      let fetchFn: typeof fetch = fetch;
      let url: string;
      let headers: Record<string, string>;
      try {
        if (
          seat.provider.kind === "plugin" ||
          rt.authHooks.has(seat.provider.plugin_id || seat.provider.id)
        ) {
          if (!seat.key)
            throw new Error(
              `Plugin provider ${seat.provider.id} has no signed-in account`,
            );
          const prep = await preparePluginRequest(
            db,
            rt,
            seat.provider,
            seat.key,
            seat.model,
            ir,
            upstreamBody,
            caller,
            sessionSeed,
          );
          fetchFn = prep.fetchFn;
          url = prep.url;
          headers = prep.headers;
          // Apply chat.headers output body headers without overriding model/body shape already built
        } else {
          if (!seat.key)
            throw new Error(`Provider ${seat.provider.id} has no API key`);
          if (!seat.provider.base_url)
            throw new Error(`Provider ${seat.provider.id} has no base URL`);
          url =
            seat.provider.base_url.replace(/\/+$/, "") +
            upstreamPath(targetProtocol, apiModel, stream);
          headers = { "content-type": "application/json" };
          if (targetProtocol === "anthropic") {
            headers["x-api-key"] = seat.key.secret;
            headers["anthropic-version"] = "2023-06-01";
          } else if (targetProtocol === "gemini") {
            headers["x-goog-api-key"] = seat.key.secret;
          } else {
            headers.authorization = `Bearer ${seat.key.secret}`;
          }
          for (const [k, v] of Object.entries(seat.provider.headers || {}))
            headers[k.toLowerCase()] = v;
          const oauthKind = seat.provider.options?.oauth;
          if ((oauthKind === 'codex' || oauthKind === 'claude') && seat.key) {
            const auth = await ensureSubscriptionAuth(db, seat.key);
            if (oauthKind === 'codex') {
              url = seat.provider.base_url.replace(/\/+$/, '') + upstreamPath('responses', apiModel, true);
              headers = { ...codexModelHeaders(auth.access, auth.accountId), accept: 'text/event-stream' };
              outboundBody = adaptCodexBody(upstreamBody, apiModel);
              forceStreamUpstream = true;
            } else {
              headers = claudeModelHeaders(auth.access, hashSessionSeed(sessionSeed || requestedModel));
              outboundBody = adaptClaudeSubscriptionBody(upstreamBody);
            }
          }
        }
      } catch (e) {
        lastError = {
          status: 400,
          text: e instanceof Error ? e.message : String(e),
        };
        continue;
      }

      const attemptStart = Date.now();
      let upstreamRes: Response;
      try {
        upstreamRes = await fetchFn(url, {
          method: "POST",
          headers,
          body: JSON.stringify(outboundBody),
        });
      } catch (e) {
        lastError = {
          status: 502,
          text: e instanceof Error ? e.message : String(e),
        };
        lastErrorTransient = true;
        if (seat.key && !pin)
          await setCooldown(db, seat.key.id, Date.now() + 30000);
        await recordUsage(
          db,
          opts,
          gwAuth,
          `${seat.provider.id}/${apiModel}`,
          seat.provider.id,
          seat.key?.id || "",
          seat,
          0,
          0,
          0,
          0,
          attemptStart,
          Date.now(),
          502,
          "network_error",
          masker.wanted,
          stream,
        );
        if (pin) return jsonResponse(errorBody(P, 502, lastError.text), 502);
        continue;
      }

      if (!upstreamRes.ok && !pin && failOverOn(upstreamRes.status)) {
        const errText = await upstreamRes.text().catch(() => "");
        const retryAfter = Number(upstreamRes.headers.get("retry-after")) || 0;
        const cooldownMs =
          upstreamRes.status === 429
            ? Math.min(300000, (retryAfter || 60) * 1000)
            : upstreamRes.status === 401
              ? 300000
              : 30000;
        if (seat.key)
          await setCooldown(db, seat.key.id, Date.now() + cooldownMs);
        lastError = {
          status: upstreamRes.status,
          text: errText.slice(0, 2000),
        };
        lastErrorTransient = true;
        await recordUsage(
          db,
          opts,
          gwAuth,
          `${seat.provider.id}/${apiModel}`,
          seat.provider.id,
          seat.key?.id || "",
          seat,
          0,
          0,
          0,
          0,
          attemptStart,
          Date.now(),
          upstreamRes.status,
          `upstream_${upstreamRes.status}`,
          masker.wanted,
          stream,
        );
        continue;
      }

      // Success or pinned non-OK response: deliver back to agent.
      if (!upstreamRes.ok) {
        const txt = await upstreamRes.text();
        let parsed: AnyObj | undefined;
        try {
          parsed = JSON.parse(txt);
        } catch {}
        await recordUsage(
          db,
          opts,
          gwAuth,
          `${seat.provider.id}/${apiModel}`,
          seat.provider.id,
          seat.key?.id || "",
          seat,
          0,
          0,
          0,
          0,
          attemptStart,
          Date.now(),
          upstreamRes.status,
          `upstream_${upstreamRes.status}`,
          masker.wanted,
          stream,
        );
        return jsonResponse(
          parsed || errorBody(P, upstreamRes.status, txt.slice(0, 1000)),
          upstreamRes.status,
        );
      }

      const keyRow = seat.key;
      const accountLabel = seat.label;

      if (!stream && forceStreamUpstream) {
        const rawText = await upstreamRes.text();
        const parser = new UpstreamStreamParser(targetProtocol, apiModel);
        const events: ReturnType<typeof parser.feed> = [];
        for (const line of rawText.split('\n')) {
          const t = line.trim();
          if (!t.startsWith('data:')) continue;
          const payload = t.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try { events.push(...parser.feed(JSON.parse(payload))) } catch {}
        }
        const irResp = aggregateEvents(events, apiModel);
        restoreIRResponse(irResp, masker);
        const clientJson = buildClientResponse({ ...irResp, model: requestedModel }, P);
        let finalBody: AnyObj = clientJson;
        for (const mw of rt.middleware) {
          if (!mw.hooks.onResponse) continue;
          const ctx = makeMiddlewareCtx(mw.options, { protocol: P, model: requestedModel, stream: false, path: opts.path, agent: caller.agent, caller, status: 200 });
          finalBody = await runMwHook<AnyObj>(mw.hooks.onResponse, [finalBody, ctx], 5000, finalBody);
        }
        const usage = irResp.usage || { input: 0, output: 0 };
        const ms = Date.now() - attemptStart;
        const urow = makeUsageRow(opts, gwAuth, `${seat.provider.id}/${apiModel}`, requestedModel, seat.provider.id, keyRow?.id || '', accountLabel, usage, computeCost(seat.model, usage), ms, ms, 200, '', masker.wanted, false);
        runInBackground(opts, db, urow, rt);
        noteGroupSuccess(seat, ms);
        notifyAsyncResponse(activeAsync, P, finalBody, 200);
        return jsonResponse(finalBody, 200);
      }

      if (!stream) {
        const rawText = await upstreamRes.text();
        let data: AnyObj;
        try {
          data = JSON.parse(rawText);
        } catch {
          await recordUsage(
            db,
            opts,
            gwAuth,
            `${seat.provider.id}/${apiModel}`,
            seat.provider.id,
            keyRow?.id || "",
            seat,
            0,
            0,
            0,
            0,
            attemptStart,
            Date.now(),
            502,
            "invalid_json",
            masker.wanted,
            false,
          );
          return jsonResponse(
            errorBody(P, 502, "Upstream returned invalid JSON"),
            502,
          );
        }
        const irResp = parseUpstreamResponse(targetProtocol, data, apiModel);
        restoreIRResponse(irResp, masker);
        const clientJson = buildClientResponse(
          { ...irResp, model: requestedModel },
          P,
        );
        // Middleware onResponse
        let finalBody: AnyObj = clientJson;
        for (const mw of rt.middleware) {
          if (!mw.hooks.onResponse) continue;
          const ctx = makeMiddlewareCtx(mw.options, {
            protocol: P,
            model: requestedModel,
            stream: false,
            path: opts.path,
            agent: caller.agent,
            caller,
            status: 200,
          });
          finalBody = await runMwHook<AnyObj>(
            mw.hooks.onResponse,
            [finalBody, ctx],
            5000,
            finalBody,
          );
        }
        const usage = irResp.usage;
        const ms = Date.now() - attemptStart;
        const ttft = Math.max(0, Date.now() - attemptStart);
        const cost = computeCost(seat.model, usage);
        const tokens = usage.input + usage.output;
        const urow = makeUsageRow(
          opts,
          gwAuth,
          `${seat.provider.id}/${apiModel}`,
          requestedModel,
          seat.provider.id,
          keyRow?.id || "",
          accountLabel,
          usage,
          cost,
          ms,
          ttft,
          200,
          "",
          masker.wanted,
          false,
        );
        runInBackground(opts, db, urow, rt);
        // Notify async hooks onResponse (best effort, non-blocking)
        noteGroupSuccess(seat, ttft);
        notifyAsyncResponse(activeAsync, P, finalBody, 200);
        return jsonResponse(finalBody, 200);
      }

      // Streaming path (some gateways ignore stream and reply JSON; convert cleanly to client SSE)
      if (
        (upstreamRes.headers.get("content-type") || "").includes(
          "application/json",
        )
      ) {
        const data = JSON.parse(await upstreamRes.text()) as AnyObj;
        const irResp = parseUpstreamResponse(targetProtocol, data, apiModel);
        restoreIRResponse(irResp, masker);
        const jsonRes = new Response(
          JSON.stringify(
            buildClientResponse({ ...irResp, model: requestedModel }, P),
          ),
          { status: 200, headers: { "content-type": "application/json" } },
        );
        const cost = computeCost(seat.model, irResp.usage);
        runInBackground(
          opts,
          db,
          makeUsageRow(
            opts,
            gwAuth,
            `${seat.provider.id}/${apiModel}`,
            requestedModel,
            seat.provider.id,
            keyRow?.id || "",
            accountLabel,
            irResp.usage,
            cost,
            Date.now() - attemptStart,
            0,
            200,
            "",
            masker.wanted,
            true,
          ),
          rt,
        );
        noteGroupSuccess(seat, Date.now() - attemptStart);
        return jsonRes;
      }
      const streamResult = await startStreamResponse({
        firstTokenSec: Number(grp?.options?.firstToken || 0) || undefined,
        upstreamRes,
        targetProtocol,
        clientProtocol: P,
        model: requestedModel,
        apiModel,
        masker,
        rt,
        mwExtra: {
          protocol: P,
          model: requestedModel,
          stream: true,
          path: opts.path,
          agent: caller.agent,
          caller,
        },
        onFinish: async (u, ms, ttftMs) => {
          const cost = computeCost(seat.model, u);
          const urow = makeUsageRow(
            opts,
            gwAuth,
            `${seat.provider.id}/${apiModel}`,
            requestedModel,
            seat.provider.id,
            keyRow?.id || "",
            accountLabel,
            u,
            cost,
            ms,
            ttftMs,
            200,
            "",
            masker.wanted,
            true,
          );
          recordSeatMetrics(seat.keyId, { ttftMs });
          runInBackground(opts, db, urow, rt);
        },
      });
      if (streamResult === null) {
        lastErrorTransient = true;
        // Stream had 0 bytes / failed immediately; record and continue failover
        lastError = { status: 502, text: "Upstream stream failed" };
        continue;
      }
      noteGroupSuccess(seat, 0);
      return streamResult.response;
    }
      patienceRound++;
      if (!(patienceDeadline && Date.now() + 1500 < patienceDeadline && lastErrorTransient)) break;
      await new Promise((r) => setTimeout(r, 1500));
    }

    const status =
      lastError?.status && lastError.status < 500 ? lastError.status : 502;
    let detail = lastError?.text || "All upstream candidates failed";
    try {
      const j = JSON.parse(detail);
      detail = j.error?.message || j.message || detail;
    } catch {}
    return jsonResponse(errorBody(P, status, detail), status);
  } catch (e) {
    if (e instanceof RejectError)
      return jsonResponse(errorBody(P, e.status, e.message), e.status);
    if (e instanceof HttpError)
      return jsonResponse(errorBody(P, e.status, e.message, e.type), e.status);
    console.error("gateway error:", e);
    return jsonResponse(
      errorBody(
        P,
        500,
        e instanceof Error ? e.message : String(e),
        "internal_error",
      ),
      500,
    );
  }
}

function safeOrigin(base: string): string | undefined {
  try {
    return new URL(base).origin;
  } catch {
    return undefined;
  }
}

export async function setCooldown(
  db: D1Database,
  keyId: string,
  until: number,
): Promise<void> {
  try {
    await updateKey(db, keyId, { cooldownUntil: until });
  } catch {}
}

function restoreIRResponse(ir: IRResponse, masker: Masker): void {
  for (const p of ir.parts) {
    if (p.type === "text" || p.type === "reasoning")
      p.text = masker.restoreText(p.text);
    else if (p.type === "tool_use" && typeof p.input === "object")
      p.input = JSON.parse(masker.restoreText(JSON.stringify(p.input)));
  }
}

function makeUsageRow(
  opts: HandleGatewayOptions,
  gwAuth: GatewayAuth,
  fullModel: string,
  reqModel: string,
  providerId: string,
  keyId: string,
  accountLabel: string,
  u: { input: number; output: number; cacheRead?: number; cacheWrite?: number },
  cost: number,
  ms: number,
  ttft: number,
  status: number,
  err: string,
  masked: boolean,
  stream: boolean,
): UsageRow {
  return {
    ts: Date.now(),
    gateway_key_id: gwAuth.gatewayKey?.id || "",
    provider_id: providerId,
    key_id: keyId,
    account_label: accountLabel,
    model: fullModel,
    requested_model: reqModel,
    protocol: opts.protocol,
    input_tokens: u.input || 0,
    output_tokens: u.output || 0,
    cache_read_tokens: u.cacheRead || 0,
    cache_write_tokens: u.cacheWrite || 0,
    cost,
    ms,
    ttft_ms: ttft,
    status,
    error_type: err,
    redacted: masked ? 1 : 0,
    stream: stream ? 1 : 0,
  };
}

async function recordUsage(
  db: D1Database,
  opts: HandleGatewayOptions,
  gwAuth: GatewayAuth,
  model: string,
  pid: string,
  keyId: string,
  seat: Seat | null,
  i: number,
  o: number,
  cr: number,
  cw: number,
  start: number,
  end: number,
  status: number,
  err: string,
  masked: boolean,
  stream: boolean,
) {
  const urow = makeUsageRow(
    opts,
    gwAuth,
    model,
    opts.body.model || model,
    pid,
    keyId,
    seat?.label || "",
    { input: i, output: o, cacheRead: cr, cacheWrite: cw },
    computeCost(seat?.model, { input: i, output: o }),
    end - start,
    end - start,
    status,
    err,
    masked,
    stream,
  );
  runInBackground(opts, db, urow, null);
}

function runInBackground(
  opts: HandleGatewayOptions,
  db: D1Database,
  urow: UsageRow,
  rt: PluginRuntime | null,
): void {
  const task = (async () => {
    try {
      await insertUsage(db, urow);
      await bumpGatewayKeyUsage(
        db,
        urow.gateway_key_id,
        urow.input_tokens + urow.output_tokens,
      );
      const pluginRt = rt || (await getPluginRuntime(db));
      await runPluginUsageHooks(pluginRt, urow);
    } catch (e) {
      console.warn("failed to write usage log:", e);
    }
  })();
  if (opts.executionCtx) opts.executionCtx.waitUntil(task);
}

function notifyAsyncResponse(
  hooks: PluginRuntime["asyncHooks"],
  protocol: string,
  reply: unknown,
  status: number,
): void {
  for (const h of hooks) {
    if (!h.onResponse) continue;
    try {
      Promise.resolve(h.onResponse(reply, { protocol, status })).catch(
        () => {},
      );
    } catch {}
  }
}

interface StreamInit {
  firstTokenSec?: number
  upstreamRes: Response;
  targetProtocol: Protocol;
  clientProtocol: Protocol;
  model: string;
  apiModel: string;
  masker: Masker;
  rt: PluginRuntime;
  mwExtra: AnyObj;
  onFinish: (
    u: { input: number; output: number; cacheRead: number; cacheWrite: number },
    ms: number,
    ttft: number,
  ) => Promise<void>;
}

async function startStreamResponse(
  init: StreamInit,
): Promise<{ response: Response } | null> {
  const { upstreamRes, targetProtocol, clientProtocol } = init;
  if (!upstreamRes.body) return null;

  const reader = upstreamRes.body.getReader();
  const decoder = new TextDecoder();
  const parser = new UpstreamStreamParser(targetProtocol, init.apiModel);
  const encoder = new ClientStreamEncoder(clientProtocol, init.model);

  // Redaction stream restorers per channel so placeholders split across chunks restore cleanly.
  const textRestorer = init.masker.restorer();
  const reasoningRestorer = init.masker.restorer();
  const toolRestorers = new Map<number, ReturnType<Masker["restorer"]>>();
  const toolArgsMap = new Map<
    number,
    { id: string; name: string; text: string }
  >();

  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const collected: CanonEvent[] = [];
  let finishReason = "stop";
  const startTime = Date.now();
  let ttft = 0;
  let sawByte = false;
  const mwState = new Map<string, AnyObj>();

  const applyMiddlewareEvent = async (
    ev: CanonEvent,
  ): Promise<CanonEvent[]> => {
    // Restore text first so hooks see the restored text (plugin contract).
    let restored = ev;
    if (ev.type === "text_delta")
      restored = { ...ev, text: textRestorer.push(ev.text) };
    else if (ev.type === "reasoning_delta")
      restored = { ...ev, text: reasoningRestorer.push(ev.text) };
    else if (ev.type === "tool_args_delta") {
      let r = toolRestorers.get(ev.index);
      if (!r) {
        r = init.masker.restorer();
        toolRestorers.set(ev.index, r);
      }
      const t = r.push(ev.arguments);
      if (!t) return [];
      restored = { ...ev, arguments: t };
    }

    if (restored.type === "text_delta" && !restored.text) return [];
    if (restored.type === "reasoning_delta" && !restored.text) return [];

    // Feed middleware onEvent (client event format) filtered by mw.events
    let curEv = restored;
    const clientObj = canonToClientEvent(curEv, clientProtocol, init.model);
    if (clientObj) {
      for (const mw of init.rt.middleware) {
        if (!mw.hooks.onEvent) continue;
        if (mw.events && mw.events.length) {
          const t = String(clientObj.type || "");
          if (!mw.events.includes(t)) continue;
        }
        const ctx = makeMiddlewareCtx(mw.options, {
          ...init.mwExtra,
          state:
            mwState.get(mw.name) ||
            (mwState.set(mw.name, {}), mwState.get(mw.name)!),
          status: 200,
        });
        try {
          const out = await runMwHook<AnyObj | null>(
            mw.hooks.onEvent,
            [structuredClone(clientObj), ctx],
            1000,
            clientObj,
          );
          if (out === null) return []; // drop event
          if (out && typeof out === "object")
            curEv = clientEventBackToCanon(out, curEv);
        } catch {}
      }
    }
    return [curEv];
  };

  const encoderFor = (evs: CanonEvent[]): string => {
    let out = "";
    for (const ev of evs) {
      collected.push(ev);
      if (ev.type === "usage") {
        if (ev.usage.input !== undefined) usage.input = ev.usage.input;
        if (ev.usage.output !== undefined) usage.output = ev.usage.output;
        if (ev.usage.cacheRead !== undefined)
          usage.cacheRead = ev.usage.cacheRead;
        if (ev.usage.cacheWrite !== undefined)
          usage.cacheWrite = ev.usage.cacheWrite;
      }
      if (ev.type === "done") finishReason = ev.finishReason || finishReason;
      if (ev.type === "tool_start")
        toolArgsMap.set(ev.index, { id: ev.id, name: ev.name, text: "" });
      if (ev.type === "tool_args_delta") {
        const t = toolArgsMap.get(ev.index);
        if (t) t.text += ev.arguments;
      }
      // For Gemini tool_end synthesis on done, convert tool events appropriately:
      out += encoder.feed([ev]);
    }
    return out;
  };

  let prefetchedLines: string[] = [];
  let carryBuf = "";
  if (init.firstTokenSec && init.firstTokenSec > 0) {
    const deadline = Date.now() + init.firstTokenSec * 1000;
    const preview = new UpstreamStreamParser(targetProtocol, init.apiModel);
    let buf = "";
    let sawContent = false;
    let ended = false;
    while (!sawContent && !ended && Date.now() < deadline) {
      const remaining = Math.max(20, deadline - Date.now());
      let timer: ReturnType<typeof setTimeout> | undefined;
      const res = await Promise.race([
        reader.read().then((v) => ({ v, timeout: false as const })),
        new Promise<{ timeout: true }>((r) => { timer = setTimeout(() => r({ timeout: true }), remaining); }),
      ]).finally(() => { if (timer) clearTimeout(timer); });
      if (res.timeout) break;
      if (res.v.done) { ended = true; break; }
      buf += decoder.decode(res.v.value, { stream: true });
      const ls = buf.split(/\r?\n/);
      buf = ls.pop() || "";
      for (const ln of ls) {
        prefetchedLines.push(ln);
        const t = ln.trim();
        if (!t.startsWith("data:")) continue;
        const p = t.slice(5).trim();
        if (!p || p === "[DONE]") continue;
        try {
          const pe = preview.feed(JSON.parse(p));
          if (pe.some((e) => e.type === "text_delta" || e.type === "reasoning_delta" || e.type === "tool_start" || e.type === "tool_args_delta")) sawContent = true;
        } catch {}
      }
    }
    if (!sawContent && !ended && Date.now() >= deadline) {
      try { await reader.cancel(); } catch {}
      return null;
    }
    carryBuf = buf;
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();

    const handleLines = async (lines: string[]) => {
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          let obj: AnyObj;
          try {
            obj = JSON.parse(payload);
          } catch {
            continue;
          }
          const evs = parser.feed(obj);
          for (const ev of evs) {
            if (
              ttft === 0 &&
              (ev.type === "text_delta" || ev.type === "reasoning_delta")
            )
              ttft = Date.now() - startTime;
            const processed = await applyMiddlewareEvent(ev);
            const chunk = encoderFor(processed);
            if (chunk) await writer.write(enc.encode(chunk));
          }
        }
    };
  const runPump = async () => {
    let buffer = carryBuf;
    try {
      if (prefetchedLines.length) await handleLines(prefetchedLines);
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        sawByte = true;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || "";
        await handleLines(lines);
      }
      // Flush pending restorer buffers
      const tailEvents: CanonEvent[] = [];
      const textTail = textRestorer.push("", true);
      if (textTail) tailEvents.push({ type: "text_delta", text: textTail });
      const reasTail = reasoningRestorer.push("", true);
      if (reasTail)
        tailEvents.push({ type: "reasoning_delta", text: reasTail });
      if (tailEvents.length)
        await writer.write(enc.encode(encoderFor(tailEvents)));
      // Ensure Gemini tool calls emitted and stream finalized cleanly
      if (clientProtocol === "gemini") {
        let tail = "";
        for (const [idx, t] of [...toolArgsMap.entries()].sort(
          (a, b) => a[0] - b[0],
        )) {
          tail += encoder.feed([
            {
              type: "tool_end",
              index: idx,
              id: t.id,
              name: t.name,
              input: safeParse(t.text),
            },
          ]);
        }
        tail += encoder.finish();
        if (tail) await writer.write(enc.encode(tail));
      } else {
        const fin =
          encoder.feed([{ type: "done", finishReason }]) + encoder.finish();
        if (fin) await writer.write(enc.encode(fin));
      }
      void clientEventToWire;
    } catch (e) {
      console.warn("stream pump error:", e);
    } finally {
      try {
        await writer.close();
      } catch {}
      const totalUsage = {
        input: usage.input,
        output: usage.output,
        cacheRead: usage.cacheRead,
        cacheWrite: usage.cacheWrite,
      };
      void aggregateEvents(collected, init.model);
      notifyAsyncResponse(
        init.rt.asyncHooks,
        clientProtocol,
        { status: 200, model: init.model, stream: true, finishReason },
        200,
      );
      await init.onFinish(
        totalUsage,
        Math.max(0, Date.now() - startTime),
        ttft,
      );
    }
  };

  // We need DB/env to record usage; pass through closure from outer scope below:
  runPump();
  return {
    response: new Response(readable, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    }),
  };
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
