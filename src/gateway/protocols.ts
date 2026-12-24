import type {
  CanonEvent,
  IRMessage,
  IRPart,
  IRRequest,
  IRResponse,
  Protocol,
  UsageTokens,
} from "../types";

type AnyObj = Record<string, any>;

export function parseProtocolBody(protocol: Protocol, body: AnyObj): IRRequest {
  switch (protocol) {
    case "chat":
      return fromChat(body);
    case "anthropic":
      return fromAnthropic(body);
    case "responses":
      return fromResponses(body);
    case "gemini":
      return fromGemini(body);
  }
}

export function buildUpstreamBody(
  ir: IRRequest,
  target: Protocol,
  apiModel: string,
): AnyObj {
  switch (target) {
    case "chat":
      return toChat(ir, apiModel);
    case "anthropic":
      return toAnthropic(ir, apiModel);
    case "responses":
      return toResponses(ir, apiModel);
    case "gemini":
      return toGemini(ir);
  }
}

export function upstreamProtocolFor(
  npm: string | undefined,
  kind?: string,
): Protocol {
  if (
    kind === "anthropic" ||
    kind === "gemini" ||
    kind === "responses" ||
    kind === "chat"
  ) {
    if (kind === "chat") return npm === "@ai-sdk/openai" ? "responses" : "chat";
    return kind;
  }
  if (npm === "@ai-sdk/anthropic" || npm === "@ai-sdk/google-vertex/anthropic")
    return "anthropic";
  if (npm === "@ai-sdk/openai" || npm === "@ai-sdk/azure") return "responses";
  if (npm === "@ai-sdk/google" || npm === "@ai-sdk/google-vertex")
    return "gemini";
  return "chat";
}

export function upstreamPath(
  target: Protocol,
  apiModel: string,
  stream: boolean,
): string {
  switch (target) {
    case "chat":
      return "/chat/completions";
    case "anthropic":
      return "/messages";
    case "responses":
      return "/responses";
    case "gemini":
      return `/models/${encodeURIComponent(apiModel)}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
  }
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (typeof b === "string" ? b : b?.text || ""))
      .filter(Boolean)
      .join("\n");
  }
  return content == null ? "" : JSON.stringify(content);
}

function safeJson(s: unknown): unknown {
  if (typeof s !== "string") return s ?? {};
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

// ---- Client -> IR ----

function fromChat(b: AnyObj): IRRequest {
  const messages: IRMessage[] = [];
  let system = "";
  for (const m of b.messages || []) {
    if (m.role === "system" || m.role === "developer") {
      system += (system ? "\n" : "") + textOf(m.content);
      continue;
    }
    if (m.role === "tool") {
      messages.push({
        role: "tool",
        parts: [
          {
            type: "tool_result",
            toolUseId: m.tool_call_id || "",
            content: textOf(m.content),
          },
        ],
      });
      continue;
    }
    const parts: IRPart[] = [];
    if (Array.isArray(m.content)) {
      for (const c of m.content) {
        if (c.type === "text" || typeof c === "string")
          parts.push({ type: "text", text: c.text ?? String(c) });
        else if (c.type === "image_url")
          parts.push({ type: "image", url: c.image_url?.url || c.image_url });
      }
    } else if (m.content) parts.push({ type: "text", text: String(m.content) });
    if (typeof m.reasoning_content === "string" && m.reasoning_content)
      parts.unshift({ type: "reasoning", text: m.reasoning_content });
    for (const tc of m.tool_calls || []) {
      parts.push({
        type: "tool_use",
        id: tc.id || `call_${Math.random().toString(36).slice(2, 10)}`,
        name: tc.function?.name || "",
        input: safeJson(tc.function?.arguments),
      });
    }
    messages.push({
      role: m.role === "assistant" ? "assistant" : "user",
      parts,
    });
  }
  const tools = Array.isArray(b.tools)
    ? b.tools.map((t: AnyObj) => {
        const fn = t.function || t;
        return {
          name: fn.name,
          description: fn.description,
          input_schema: fn.parameters || { type: "object", properties: {} },
        };
      })
    : undefined;
  return {
    model: String(b.model || ""),
    system,
    messages,
    tools,
    tool_choice: b.tool_choice,
    max_tokens: b.max_tokens ?? b.max_completion_tokens,
    temperature: b.temperature,
    top_p: b.top_p,
    stop: Array.isArray(b.stop)
      ? b.stop
      : typeof b.stop === "string"
        ? [b.stop]
        : undefined,
    stream: Boolean(b.stream),
    extra: pickExtra(b, [
      "reasoning_effort",
      "user",
      "response_format",
      "seed",
      "presence_penalty",
      "frequency_penalty",
      "parallel_tool_calls",
    ]),
  };
}

function fromAnthropic(b: AnyObj): IRRequest {
  let system = "";
  if (typeof b.system === "string") system = b.system;
  else if (Array.isArray(b.system))
    system = b.system.map((x: AnyObj) => x.text || "").join("\n");
  const messages: IRMessage[] = [];
  for (const m of b.messages || []) {
    const parts: IRPart[] = [];
    const blocks = Array.isArray(m.content)
      ? m.content
      : [{ type: "text", text: String(m.content ?? "") }];
    let role: "user" | "assistant" =
      m.role === "assistant" ? "assistant" : "user";
    for (const blk of blocks) {
      if (blk.type === "text")
        parts.push({ type: "text", text: blk.text || "" });
      else if (blk.type === "thinking")
        parts.push({ type: "reasoning", text: blk.thinking || "" });
      else if (blk.type === "tool_use")
        parts.push({
          type: "tool_use",
          id: blk.id || "",
          name: blk.name || "",
          input: blk.input ?? {},
        });
      else if (blk.type === "tool_result") {
        parts.push({
          type: "tool_result",
          toolUseId: blk.tool_use_id || "",
          content: textOf(blk.content),
          isError: blk.is_error,
        });
      } else if (blk.type === "image") {
        const src = blk.source || {};
        if (src.type === "base64")
          parts.push({
            type: "image",
            mediaType: src.media_type,
            data: src.data,
          });
        else if (src.url) parts.push({ type: "image", url: src.url });
      }
    }
    if (role === "user" && parts.some((p) => p.type === "tool_result"))
      role = "user";
    messages.push({ role, parts });
  }
  const tools = Array.isArray(b.tools)
    ? b.tools.map((t: AnyObj) => ({
        name: t.name,
        description: t.description,
        input_schema: t.input_schema,
      }))
    : undefined;
  return {
    model: String(b.model || ""),
    system,
    messages,
    tools,
    tool_choice: b.tool_choice,
    max_tokens: b.max_tokens,
    temperature: b.temperature,
    top_p: b.top_p,
    stop: b.stop_sequences,
    stream: Boolean(b.stream),
    reasoning: b.thinking,
    extra: pickExtra(b, ["metadata"]),
  };
}

function fromResponses(b: AnyObj): IRRequest {
  let system = typeof b.instructions === "string" ? b.instructions : "";
  const messages: IRMessage[] = [];
  if (typeof b.input === "string") {
    messages.push({ role: "user", parts: [{ type: "text", text: b.input }] });
  } else if (Array.isArray(b.input)) {
    for (const item of b.input) {
      if (item.type === "function_call") {
        messages.push({
          role: "assistant",
          parts: [
            {
              type: "tool_use",
              id: item.call_id || item.id || "",
              name: item.name || "",
              input: safeJson(item.arguments),
            },
          ],
        });
      } else if (item.type === "function_call_output") {
        messages.push({
          role: "tool",
          parts: [
            {
              type: "tool_result",
              toolUseId: item.call_id || "",
              content: textOf(item.output),
            },
          ],
        });
      } else if (item.type === "message" || item.role) {
        if (item.role === "system" || item.role === "developer") {
          system += (system ? "\n" : "") + textOf(item.content);
          continue;
        }
        const parts: IRPart[] = [];
        const content = Array.isArray(item.content)
          ? item.content
          : [{ type: "input_text", text: String(item.content ?? "") }];
        for (const c of content) {
          if (
            c.type === "text" ||
            c.type === "input_text" ||
            c.type === "output_text"
          )
            parts.push({ type: "text", text: c.text || "" });
          else if (c.type === "input_image" && c.image_url)
            parts.push({ type: "image", url: c.image_url });
        }
        messages.push({
          role: item.role === "assistant" ? "assistant" : "user",
          parts,
        });
      }
    }
  }
  const tools = Array.isArray(b.tools)
    ? b.tools
        .filter((t: AnyObj) => t.type === "function" || t.name)
        .map((t: AnyObj) => ({
          name: t.name || t.function?.name,
          description: t.description || t.function?.description,
          input_schema: t.parameters ||
            t.function?.parameters || { type: "object", properties: {} },
        }))
    : undefined;
  return {
    model: String(b.model || ""),
    system,
    messages,
    tools,
    tool_choice: b.tool_choice,
    max_tokens: b.max_output_tokens,
    temperature: b.temperature,
    top_p: b.top_p,
    stream: Boolean(b.stream),
    reasoning: b.reasoning,
  };
}

function fromGemini(b: AnyObj, modelFromPath = ""): IRRequest {
  let system = "";
  const sp = b.systemInstruction?.parts || b.system_instruction?.parts;
  if (Array.isArray(sp))
    system = sp.map((p: AnyObj) => p.text || "").join("\n");
  const messages: IRMessage[] = [];
  for (const c of b.contents || []) {
    const parts: IRPart[] = [];
    for (const p of c.parts || []) {
      if (p.text !== undefined)
        parts.push(
          p.thought
            ? { type: "reasoning", text: p.text }
            : { type: "text", text: p.text },
        );
      else if (p.inlineData || p.inline_data) {
        const d = p.inlineData || p.inline_data;
        parts.push({
          type: "image",
          mediaType: d.mimeType || d.mime_type,
          data: d.data,
        });
      } else if (p.functionCall || p.function_call) {
        const fc = p.functionCall || p.function_call;
        parts.push({
          type: "tool_use",
          id: fc.id || `call_${Math.random().toString(36).slice(2, 8)}`,
          name: fc.name,
          input: fc.args || {},
        });
      } else if (p.functionResponse || p.function_response) {
        const fr = p.functionResponse || p.function_response;
        parts.push({
          type: "tool_result",
          toolUseId: fr.id || fr.name || "",
          content: textOf(fr.response || fr),
        });
      }
    }
    messages.push({ role: c.role === "model" ? "assistant" : "user", parts });
  }
  let tools: IRRequest["tools"];
  const decls = b.tools?.flatMap(
    (t: AnyObj) => t.functionDeclarations || t.function_declarations || [],
  );
  if (decls?.length)
    tools = decls.map((d: AnyObj) => ({
      name: d.name,
      description: d.description,
      input_schema: d.parameters || { type: "object", properties: {} },
    }));
  return {
    model: modelFromPath || String(b.model || ""),
    system,
    messages,
    tools,
    max_tokens:
      b.generationConfig?.maxOutputTokens ||
      b.generation_config?.max_output_tokens,
    temperature:
      b.generationConfig?.temperature ?? b.generation_config?.temperature,
    top_p: b.generationConfig?.topP ?? b.generation_config?.top_p,
    stop:
      b.generationConfig?.stopSequences || b.generation_config?.stop_sequences,
    stream: false,
  };
}

function pickExtra(
  b: AnyObj,
  keys: string[],
): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (b[k] !== undefined) out[k] = b[k];
  return Object.keys(out).length ? out : undefined;
}

// ---- IR -> Upstream body ----

function irMessagesToOpenAI(ir: IRRequest): AnyObj[] {
  const out: AnyObj[] = [];
  if (ir.system) out.push({ role: "system", content: ir.system });
  for (const m of ir.messages) {
    if (m.role === "tool") {
      for (const p of m.parts)
        if (p.type === "tool_result")
          out.push({
            role: "tool",
            tool_call_id: p.toolUseId,
            content: p.content,
          });
      continue;
    }
    const toolResults = m.parts.filter((p) => p.type === "tool_result");
    if (toolResults.length && m.role !== "assistant") {
      for (const p of toolResults)
        if (p.type === "tool_result")
          out.push({
            role: "tool",
            tool_call_id: p.toolUseId,
            content: p.content,
          });
    }
    const texts = m.parts
      .filter((p): p is Extract<IRPart, { type: "text" }> => p.type === "text")
      .map((p) => p.text)
      .join("\n");
    const reasoning = m.parts
      .filter(
        (p): p is Extract<IRPart, { type: "reasoning" }> =>
          p.type === "reasoning",
      )
      .map((p) => p.text)
      .join("\n");
    const images = m.parts.filter(
      (p): p is Extract<IRPart, { type: "image" }> => p.type === "image",
    );
    const toolUses = m.parts.filter(
      (p): p is Extract<IRPart, { type: "tool_use" }> => p.type === "tool_use",
    );
    const msg: AnyObj = { role: m.role };
    if (images.length) {
      const content: AnyObj[] = [];
      if (texts) content.push({ type: "text", text: texts });
      for (const im of images)
        content.push({
          type: "image_url",
          image_url: {
            url:
              im.url || `data:${im.mediaType || "image/png"};base64,${im.data}`,
          },
        });
      msg.content = content;
    } else msg.content = texts || (toolUses.length ? null : "");
    if (reasoning && m.role === "assistant") msg.reasoning_content = reasoning;
    if (toolUses.length)
      msg.tool_calls = toolUses.map((t) => ({
        id: t.id,
        type: "function",
        function: {
          name: t.name,
          arguments:
            typeof t.input === "string"
              ? t.input
              : JSON.stringify(t.input ?? {}),
        },
      }));
    out.push(msg);
  }
  return out;
}

function toChat(ir: IRRequest, model: string): AnyObj {
  const body: AnyObj = {
    model,
    messages: irMessagesToOpenAI(ir),
    stream: Boolean(ir.stream),
  };
  if (ir.max_tokens) body.max_tokens = ir.max_tokens;
  if (ir.temperature !== undefined) body.temperature = ir.temperature;
  if (ir.top_p !== undefined) body.top_p = ir.top_p;
  if (ir.stop?.length) body.stop = ir.stop;
  if (ir.tools?.length)
    body.tools = ir.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.input_schema,
      },
    }));
  if (ir.tool_choice !== undefined) body.tool_choice = ir.tool_choice;
  if (ir.stream) body.stream_options = { include_usage: true };
  if (ir.extra) Object.assign(body, ir.extra);
  return body;
}

function toAnthropic(ir: IRRequest, model: string): AnyObj {
  const msgs: AnyObj[] = [];
  for (const m of ir.messages) {
    const blocks: AnyObj[] = [];
    for (const p of m.parts) {
      if (p.type === "text" && p.text)
        blocks.push({ type: "text", text: p.text });
      else if (p.type === "image") {
        if (p.data)
          blocks.push({
            type: "image",
            source: {
              type: "base64",
              media_type: p.mediaType || "image/png",
              data: p.data,
            },
          });
        else if (p.url)
          blocks.push({ type: "image", source: { type: "url", url: p.url } });
      } else if (p.type === "tool_use")
        blocks.push({
          type: "tool_use",
          id: p.id,
          name: p.name,
          input: p.input ?? {},
        });
      else if (p.type === "tool_result")
        blocks.push({
          type: "tool_result",
          tool_use_id: p.toolUseId,
          content: p.content,
          ...(p.isError ? { is_error: true } : {}),
        });
    }
    if (!blocks.length) continue;
    const role = m.role === "assistant" ? "assistant" : "user";
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else msgs.push({ role, content: blocks });
  }
  const body: AnyObj = {
    model,
    messages: msgs,
    max_tokens: ir.max_tokens || 8192,
    stream: Boolean(ir.stream),
  };
  if (ir.system) body.system = ir.system;
  if (ir.temperature !== undefined) body.temperature = ir.temperature;
  if (ir.top_p !== undefined) body.top_p = ir.top_p;
  if (ir.stop?.length) body.stop_sequences = ir.stop;
  if (ir.tools?.length)
    body.tools = ir.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.input_schema,
    }));
  if (
    ir.tool_choice &&
    typeof ir.tool_choice === "object" &&
    (ir.tool_choice as AnyObj).type === "tool"
  )
    body.tool_choice = { type: "tool", name: (ir.tool_choice as AnyObj).name };
  return body;
}

function toResponses(ir: IRRequest, model: string): AnyObj {
  const input: AnyObj[] = [];
  for (const m of ir.messages) {
    if (m.role === "tool") {
      for (const p of m.parts)
        if (p.type === "tool_result")
          input.push({
            type: "function_call_output",
            call_id: p.toolUseId,
            output: p.content,
          });
      continue;
    }
    for (const p of m.parts) {
      if (p.type === "tool_use")
        input.push({
          type: "function_call",
          call_id: p.id,
          name: p.name,
          arguments:
            typeof p.input === "string"
              ? p.input
              : JSON.stringify(p.input ?? {}),
        });
    }
    const text = m.parts
      .filter((p) => p.type === "text")
      .map((p: AnyObj) => p.text)
      .join("\n");
    if (text)
      input.push({
        role: m.role === "assistant" ? "assistant" : "user",
        content: [
          { type: m.role === "assistant" ? "output_text" : "input_text", text },
        ],
      });
  }
  const body: AnyObj = { model, input, stream: Boolean(ir.stream) };
  if (ir.system) body.instructions = ir.system;
  if (ir.max_tokens) body.max_output_tokens = ir.max_tokens;
  if (ir.temperature !== undefined) body.temperature = ir.temperature;
  if (ir.top_p !== undefined) body.top_p = ir.top_p;
  if (ir.tools?.length)
    body.tools = ir.tools.map((t) => ({
      type: "function",
      name: t.name,
      description: t.description,
      parameters: t.input_schema,
    }));
  return body;
}

function toGemini(ir: IRRequest): AnyObj {
  const contents: AnyObj[] = [];
  for (const m of ir.messages) {
    const parts: AnyObj[] = [];
    for (const p of m.parts) {
      if (p.type === "text") parts.push({ text: p.text });
      else if (p.type === "image" && p.data)
        parts.push({
          inlineData: { mimeType: p.mediaType || "image/png", data: p.data },
        });
      else if (p.type === "tool_use")
        parts.push({ functionCall: { name: p.name, args: p.input ?? {} } });
      else if (p.type === "tool_result")
        parts.push({
          functionResponse: {
            name: p.toolUseId,
            response: { content: p.content },
          },
        });
    }
    if (!parts.length) continue;
    const role = m.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  const body: AnyObj = { contents };
  if (ir.system) body.systemInstruction = { parts: [{ text: ir.system }] };
  const gc: AnyObj = {};
  if (ir.max_tokens) gc.maxOutputTokens = ir.max_tokens;
  if (ir.temperature !== undefined) gc.temperature = ir.temperature;
  if (ir.top_p !== undefined) gc.topP = ir.top_p;
  if (ir.stop?.length) gc.stopSequences = ir.stop;
  if (Object.keys(gc).length) body.generationConfig = gc;
  if (ir.tools?.length)
    body.tools = [
      {
        functionDeclarations: ir.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.input_schema,
        })),
      },
    ];
  return body;
}

// ---- Upstream non-stream JSON -> IRResponse ----

export function parseUpstreamResponse(
  protocol: Protocol,
  data: AnyObj,
  fallbackModel: string,
): IRResponse {
  const usage: UsageTokens = { input: 0, output: 0 };
  if (protocol === "chat") {
    const choice = data.choices?.[0] || {};
    const msg = choice.message || {};
    const parts: IRPart[] = [];
    if (msg.reasoning_content)
      parts.push({ type: "reasoning", text: String(msg.reasoning_content) });
    if (msg.content) parts.push({ type: "text", text: textOf(msg.content) });
    for (const tc of msg.tool_calls || []) {
      parts.push({
        type: "tool_use",
        id: tc.id || "",
        name: tc.function?.name || "",
        input: safeJson(tc.function?.arguments),
      });
    }
    usage.input = data.usage?.prompt_tokens || 0;
    usage.output = data.usage?.completion_tokens || 0;
    usage.cacheRead = data.usage?.prompt_tokens_details?.cached_tokens || 0;
    return {
      id: data.id || "chatcmpl-upstream",
      model: data.model || fallbackModel,
      parts,
      finishReason: mapFinishFromChat(choice.finish_reason),
      usage,
    };
  }
  if (protocol === "anthropic") {
    const parts: IRPart[] = [];
    for (const blk of data.content || []) {
      if (blk.type === "text")
        parts.push({ type: "text", text: blk.text || "" });
      else if (blk.type === "thinking")
        parts.push({ type: "reasoning", text: blk.thinking || "" });
      else if (blk.type === "tool_use")
        parts.push({
          type: "tool_use",
          id: blk.id || "",
          name: blk.name || "",
          input: blk.input ?? {},
        });
    }
    usage.input = data.usage?.input_tokens || 0;
    usage.output = data.usage?.output_tokens || 0;
    usage.cacheRead = data.usage?.cache_read_input_tokens || 0;
    usage.cacheWrite = data.usage?.cache_creation_input_tokens || 0;
    return {
      id: data.id || "msg_upstream",
      model: data.model || fallbackModel,
      parts,
      finishReason: mapFinishFromAnthropic(data.stop_reason),
      usage,
    };
  }
  if (protocol === "responses") {
    const parts: IRPart[] = [];
    for (const item of data.output || []) {
      if (item.type === "message") {
        for (const c of item.content || [])
          if (c.type === "output_text" || c.type === "text")
            parts.push({ type: "text", text: c.text || "" });
      } else if (item.type === "reasoning") {
        const rTexts: string[] = [];
        for (const c of item.summary || []) if (c.text) rTexts.push(String(c.text));
        for (const c of item.content || []) if (c.text) rTexts.push(String(c.text));
        if (rTexts.length) parts.unshift({ type: "reasoning", text: rTexts.join("\n") });
      } else if (item.type === "function_call") {
        parts.push({
          type: "tool_use",
          id: item.call_id || item.id || "",
          name: item.name || "",
          input: safeJson(item.arguments),
        });
      }
    }
    usage.input = data.usage?.input_tokens || 0;
    usage.output = data.usage?.output_tokens || 0;
    usage.cacheRead = data.usage?.input_tokens_details?.cached_tokens || 0;
    return {
      id: data.id || "resp_upstream",
      model: data.model || fallbackModel,
      parts,
      finishReason: data.output?.some((i: AnyObj) => i.type === "function_call")
        ? "tool_calls"
        : "stop",
      usage,
    };
  }
  // gemini
  const parts: IRPart[] = [];
  const cand = data.candidates?.[0] || {};
  for (const p of cand.content?.parts || []) {
    if (p.functionCall || p.function_call) {
      const fc = p.functionCall || p.function_call;
      parts.push({
        type: "tool_use",
        id: fc.id || `call_${parts.length}`,
        name: fc.name,
        input: fc.args || {},
      });
    } else if (p.text)
      parts.push({ type: p.thought ? "reasoning" : "text", text: p.text });
  }
  usage.input = data.usageMetadata?.promptTokenCount || 0;
  usage.output = data.usageMetadata?.candidatesTokenCount || 0;
  usage.cacheRead = data.usageMetadata?.cachedContentTokenCount || 0;
  return {
    id: data.responseId || "gemini_resp",
    model: fallbackModel,
    parts,
    finishReason: parts.some((p) => p.type === "tool_use")
      ? "tool_calls"
      : "stop",
    usage,
  };
}

function mapFinishFromChat(r?: string): string {
  if (r === "tool_calls") return "tool_calls";
  if (r === "length") return "length";
  if (r === "content_filter") return "content_filter";
  return "stop";
}

function mapFinishFromAnthropic(r?: string): string {
  if (r === "tool_use") return "tool_calls";
  if (r === "max_tokens") return "length";
  return "stop";
}

function mapFinishToChat(f: string): string {
  return f === "tool_calls" ? "tool_calls" : f === "length" ? "length" : "stop";
}

function mapFinishToAnthropic(f: string): string {
  return f === "tool_calls"
    ? "tool_use"
    : f === "length"
      ? "max_tokens"
      : "end_turn";
}

// ---- IRResponse -> Client non-stream JSON ----

export function buildClientResponse(
  ir: IRResponse,
  protocol: Protocol,
): AnyObj {
  const text = ir.parts
    .filter((p): p is Extract<IRPart, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("");
  const reasoning = ir.parts
    .filter(
      (p): p is Extract<IRPart, { type: "reasoning" }> =>
        p.type === "reasoning",
    )
    .map((p) => p.text)
    .join("");
  const tools = ir.parts.filter(
    (p): p is Extract<IRPart, { type: "tool_use" }> => p.type === "tool_use",
  );
  if (protocol === "chat") {
    return {
      id: ir.id,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: ir.model,
      choices: [
        {
          index: 0,
          finish_reason: mapFinishToChat(ir.finishReason),
          message: {
            role: "assistant",
            content: text || null,
            ...(reasoning ? { reasoning_content: reasoning } : {}),
            ...(tools.length
              ? {
                  tool_calls: tools.map((t) => ({
                    id: t.id,
                    type: "function",
                    function: {
                      name: t.name,
                      arguments:
                        typeof t.input === "string"
                          ? t.input
                          : JSON.stringify(t.input ?? {}),
                    },
                  })),
                }
              : {}),
          },
        },
      ],
      usage: {
        prompt_tokens: ir.usage.input,
        completion_tokens: ir.usage.output,
        total_tokens: ir.usage.input + ir.usage.output,
        ...(ir.usage.cacheRead
          ? { prompt_tokens_details: { cached_tokens: ir.usage.cacheRead } }
          : {}),
      },
    };
  }
  if (protocol === "anthropic") {
    const content: AnyObj[] = [];
    if (reasoning) content.push({ type: "thinking", thinking: reasoning });
    if (text) content.push({ type: "text", text });
    for (const t of tools)
      content.push({
        type: "tool_use",
        id: t.id,
        name: t.name,
        input: t.input ?? {},
      });
    return {
      id: ir.id,
      type: "message",
      role: "assistant",
      model: ir.model,
      content,
      stop_reason: mapFinishToAnthropic(ir.finishReason),
      stop_sequence: null,
      usage: {
        input_tokens: ir.usage.input,
        output_tokens: ir.usage.output,
        ...(ir.usage.cacheRead
          ? { cache_read_input_tokens: ir.usage.cacheRead }
          : {}),
      },
    };
  }
  if (protocol === "responses") {
    const output: AnyObj[] = [];
    for (const t of tools)
      output.push({
        type: "function_call",
        id: t.id,
        call_id: t.id,
        name: t.name,
        arguments:
          typeof t.input === "string" ? t.input : JSON.stringify(t.input ?? {}),
        status: "completed",
      });
    if (text || !output.length)
      output.push({
        type: "message",
        id: `${ir.id}_msg`,
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      });
    return {
      id: ir.id,
      object: "response",
      created_at: Math.floor(Date.now() / 1000),
      status: "completed",
      model: ir.model,
      output,
      usage: {
        input_tokens: ir.usage.input,
        output_tokens: ir.usage.output,
        total_tokens: ir.usage.input + ir.usage.output,
      },
    };
  }
  const parts: AnyObj[] = [];
  if (text) parts.push({ text });
  for (const t of tools)
    parts.push({ functionCall: { name: t.name, args: t.input ?? {} } });
  return {
    candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
    usageMetadata: {
      promptTokenCount: ir.usage.input,
      candidatesTokenCount: ir.usage.output,
      totalTokenCount: ir.usage.input + ir.usage.output,
    },
  };
}

// ---- Upstream SSE JSON payloads -> Canonical events ----

export class UpstreamStreamParser {
  private toolSeen = new Set<number>();
  private openTools = new Map<
    number,
    { id: string; name: string; args: string }
  >();
  private anthropicBlockType = new Map<number, "text" | "thinking" | "tool">();
  private anthropicToolIds = new Map<number, string>();

  constructor(
    private protocol: Protocol,
    private fallbackModel: string,
  ) {}

  feed(data: AnyObj): CanonEvent[] {
    const evs: CanonEvent[] = [];
    if (data.error || data.type === "error") {
      evs.push({ type: "done", finishReason: "stop" });
      return evs;
    }
    if (this.protocol === "chat") {
      const choice = data.choices?.[0];
      if (data.usage)
        evs.push({
          type: "usage",
          usage: {
            input: data.usage.prompt_tokens || 0,
            output: data.usage.completion_tokens || 0,
            cacheRead: data.usage.prompt_tokens_details?.cached_tokens || 0,
          },
        });
      if (choice) {
        const d = choice.delta || {};
        if (d.reasoning_content)
          evs.push({ type: "reasoning_delta", text: d.reasoning_content });
        if (d.content) evs.push({ type: "text_delta", text: d.content });
        for (const tc of d.tool_calls || []) {
          const idx = tc.index ?? 0;
          if (!this.toolSeen.has(idx) || tc.id) {
            this.toolSeen.add(idx);
            evs.push({
              type: "tool_start",
              index: idx,
              id: tc.id || `call_${idx}`,
              name: tc.function?.name || "",
            });
          }
          if (tc.function?.arguments)
            evs.push({
              type: "tool_args_delta",
              index: idx,
              arguments: tc.function.arguments,
            });
        }
        if (choice.finish_reason)
          evs.push({
            type: "done",
            finishReason: mapFinishFromChat(choice.finish_reason),
          });
      }
      return evs;
    }
    if (this.protocol === "anthropic") {
      if (data.type === "message_start") {
        const u = data.message?.usage || {};
        evs.push({
          type: "start",
          id: data.message?.id || "",
          model: data.message?.model || this.fallbackModel,
          usage: {
            input: u.input_tokens || 0,
            cacheRead: u.cache_read_input_tokens || 0,
            cacheWrite: u.cache_creation_input_tokens || 0,
          },
        });
      } else if (data.type === "content_block_start") {
        const i = data.index ?? 0;
        const cb = data.content_block || {};
        if (cb.type === "tool_use") {
          this.anthropicBlockType.set(i, "tool");
          this.anthropicToolIds.set(i, cb.id || "");
          evs.push({
            type: "tool_start",
            index: i,
            id: cb.id || `call_${i}`,
            name: cb.name || "",
          });
        } else
          this.anthropicBlockType.set(
            i,
            cb.type === "thinking" ? "thinking" : "text",
          );
      } else if (data.type === "content_block_delta") {
        const i = data.index ?? 0;
        const d = data.delta || {};
        if (d.type === "text_delta" && d.text)
          evs.push({ type: "text_delta", text: d.text });
        else if (d.type === "thinking_delta" && d.thinking)
          evs.push({ type: "reasoning_delta", text: d.thinking });
        else if (d.type === "input_json_delta" && d.partial_json)
          evs.push({
            type: "tool_args_delta",
            index: i,
            arguments: d.partial_json,
          });
      } else if (data.type === "message_delta") {
        if (data.usage)
          evs.push({
            type: "usage",
            usage: { output: data.usage.output_tokens || 0 },
          });
        if (data.delta?.stop_reason)
          evs.push({
            type: "done",
            finishReason: mapFinishFromAnthropic(data.delta.stop_reason),
          });
      } else if (data.type === "message_stop") {
        evs.push({ type: "done", finishReason: "stop" });
      }
      return evs;
    }
    if (this.protocol === "responses") {
      const t = data.type;
      if (t === "response.output_text.delta" && data.delta)
        evs.push({ type: "text_delta", text: data.delta });
      else if (
        (t === "response.reasoning_summary_text.delta" ||
          t === "response.reasoning_text.delta") &&
        data.delta
      )
        evs.push({ type: "reasoning_delta", text: data.delta });
      else if (
        t === "response.output_item.added" &&
        data.item?.type === "function_call"
      ) {
        const idx = data.output_index ?? 0;
        this.toolSeen.add(idx);
        evs.push({
          type: "tool_start",
          index: idx,
          id: data.item.call_id || data.item.id || "",
          name: data.item.name || "",
        });
      } else if (t === "response.function_call_arguments.delta" && data.delta) {
        evs.push({
          type: "tool_args_delta",
          index: data.output_index ?? 0,
          arguments: data.delta,
        });
      } else if (t === "response.completed" || t === "response.done") {
        const u = data.response?.usage;
        if (u)
          evs.push({
            type: "usage",
            usage: {
              input: u.input_tokens || 0,
              output: u.output_tokens || 0,
              cacheRead: u.input_tokens_details?.cached_tokens || 0,
            },
          });
        evs.push({ type: "done", finishReason: "stop" });
      }
      return evs;
    }
    // gemini chunk
    const cand = data.candidates?.[0];
    if (cand) {
      let idx = 0;
      for (const p of cand.content?.parts || []) {
        if (p.functionCall || p.function_call) {
          const fc = p.functionCall || p.function_call;
          evs.push({
            type: "tool_start",
            index: idx,
            id: `call_${Date.now().toString(36)}_${idx}`,
            name: fc.name || "",
          });
          evs.push({
            type: "tool_args_delta",
            index: idx,
            arguments: JSON.stringify(fc.args || {}),
          });
          evs.push({ type: "done", finishReason: "tool_calls" });
          idx++;
        } else if (p.text) {
          evs.push(
            p.thought
              ? { type: "reasoning_delta", text: p.text }
              : { type: "text_delta", text: p.text },
          );
        }
      }
      if (
        cand.finishReason &&
        !cand.content?.parts?.some((p: AnyObj) => p.functionCall)
      )
        evs.push({
          type: "done",
          finishReason: mapFinishFromChat(
            cand.finishReason === "MAX_TOKENS" ? "length" : "stop",
          ),
        });
    }
    if (data.usageMetadata)
      evs.push({
        type: "usage",
        usage: {
          input: data.usageMetadata.promptTokenCount || 0,
          output: data.usageMetadata.candidatesTokenCount || 0,
          cacheRead: data.usageMetadata.cachedContentTokenCount || 0,
        },
      });
    return evs;
  }
}

// Aggregate canonical events into IRResponse (for non-stream or fallback).
export function aggregateEvents(
  events: CanonEvent[],
  model: string,
): IRResponse {
  const id = events.find((e) => e.type === "start") as
    Extract<CanonEvent, { type: "start" }> | undefined;
  const texts: string[] = [];
  const reasoning: string[] = [];
  const toolMap = new Map<number, { id: string; name: string; args: string }>();
  const usage: UsageTokens = { input: 0, output: 0 };
  let finishReason = "stop";
  for (const e of events) {
    if (e.type === "text_delta") texts.push(e.text);
    else if (e.type === "reasoning_delta") reasoning.push(e.text);
    else if (e.type === "tool_start") {
      const cur = toolMap.get(e.index) || { id: e.id, name: e.name, args: "" };
      if (e.id) cur.id = e.id;
      if (e.name) cur.name = e.name;
      toolMap.set(e.index, cur);
    } else if (e.type === "tool_args_delta") {
      const cur = toolMap.get(e.index) || { id: "", name: "", args: "" };
      cur.args += e.arguments;
      toolMap.set(e.index, cur);
    } else if (e.type === "usage") {
      if (e.usage.input !== undefined) usage.input = e.usage.input;
      if (e.usage.output !== undefined) usage.output = e.usage.output;
      if (e.usage.cacheRead !== undefined) usage.cacheRead = e.usage.cacheRead;
      if (e.usage.cacheWrite !== undefined)
        usage.cacheWrite = e.usage.cacheWrite;
    } else if (e.type === "done" && e.finishReason)
      finishReason = e.finishReason;
  }
  const parts: IRPart[] = [];
  if (reasoning.length)
    parts.push({ type: "reasoning", text: reasoning.join("") });
  if (texts.length) parts.push({ type: "text", text: texts.join("") });
  for (const [i, t] of [...toolMap.entries()].sort((a, b) => a[0] - b[0])) {
    void i;
    parts.push({
      type: "tool_use",
      id: t.id || `call_${toolMap.size}`,
      name: t.name,
      input: safeJson(t.args),
    });
  }
  if (parts.some((p) => p.type === "tool_use") && finishReason === "stop")
    finishReason = "tool_calls";
  return {
    id: id?.id || `chatcmpl-${Math.random().toString(36).slice(2, 12)}`,
    model,
    parts,
    finishReason,
    usage,
  };
}

// ---- Canonical events -> Client SSE chunks ----
// Returns zero or more complete SSE blocks (strings ending in \n\n).

export class ClientStreamEncoder {
  private started = false;
  private msgId = "";
  // Anthropic block tracking
  private openBlocks = new Map<"text" | "thinking", number>();
  private toolBlockIds = new Map<number, number>(); // upstream tool index -> anthropic block index
  private nextBlockIndex = 0;
  // Responses item tracking
  private resTextItemId = "";
  private resTextOpen = false;
  private resTextBuf = "";
  private nextResIndex = 0;
  private resTextIndex = -1;
  private resTools = new Map<
    number,
    { id: string; name: string; args: string; outIndex: number }
  >();
  private usage: UsageTokens = { input: 0, output: 0 };
  private finished = false;
  private emittedDone = false;

  constructor(
    private protocol: Protocol,
    private model: string,
  ) {}

  feed(evs: CanonEvent[]): string {
    let out = "";
    for (const ev of evs) out += this.one(ev);
    return out;
  }

  finish(): string {
    if (this.finished) return "";
    this.finished = true;
    let out = "";
    for (const t of this.toolArgsRest()) out += t;
    return out + this.one({ type: "done", finishReason: "stop" });
  }

  private toolArgsRest(): string[] {
    return [];
  }

  private sse(payload: AnyObj, eventName?: string): string {
    if (this.protocol === "anthropic" || this.protocol === "responses") {
      const type = eventName || String(payload.type || "");
      return `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
    }
    return `data: ${JSON.stringify(payload)}\n\n`;
  }

  private chatChunk(
    delta: AnyObj,
    finishReason: string | null = null,
    extra: AnyObj = {},
  ): string {
    if (!this.msgId) this.msgId = "chatcmpl-petrel";
    return this.sse({
      id: this.msgId,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: this.model,
      choices:
        finishReason === null && Object.keys(delta).length === 0
          ? []
          : [{ index: 0, delta, finish_reason: finishReason }],
      ...extra,
    });
  }

  private anthropicCloseOpenBlocks(
    except?: "text" | "thinking",
    exceptTool?: number,
  ): string {
    let s = "";
    for (const [kind, idx] of [...this.openBlocks.entries()]) {
      if (kind === except) continue;
      s += this.sse({ type: "content_block_stop", index: idx });
      this.openBlocks.delete(kind);
    }
    for (const [uIdx, bIdx] of [...this.toolBlockIds.entries()]) {
      if (exceptTool !== undefined && uIdx === exceptTool) continue;
      s += this.sse({ type: "content_block_stop", index: bIdx });
      this.toolBlockIds.delete(uIdx);
    }
    return s;
  }

  private one(ev: CanonEvent): string {
    const P = this.protocol;
    if (ev.type === "usage") {
      if (ev.usage.input !== undefined) this.usage.input = ev.usage.input;
      if (ev.usage.output !== undefined) this.usage.output = ev.usage.output;
      return P === "chat" ? "" : "";
    }

    if (P === "chat") {
      if (ev.type === "start") {
        this.msgId = ev.id || this.msgId;
        if (ev.usage?.input) this.usage.input = ev.usage.input;
        if (this.started) return "";
        this.started = true;
        return this.chatChunk({ role: "assistant", content: "" });
      }
      if (ev.type === "reasoning_delta") {
        const pre = this.started ? "" : this.chatChunk({ role: "assistant" });
        this.started = true;
        return pre + this.chatChunk({ reasoning_content: ev.text });
      }
      if (ev.type === "text_delta") {
        const pre = this.started ? "" : this.chatChunk({ role: "assistant" });
        this.started = true;
        return pre + this.chatChunk({ content: ev.text });
      }
      if (ev.type === "tool_start") {
        const pre = this.started ? "" : this.chatChunk({ role: "assistant" });
        this.started = true;
        return (
          pre +
          this.chatChunk({
            tool_calls: [
              {
                index: ev.index,
                id: ev.id,
                type: "function",
                function: { name: ev.name, arguments: "" },
              },
            ],
          })
        );
      }
      if (ev.type === "tool_args_delta") {
        this.started = true;
        return this.chatChunk({
          tool_calls: [
            { index: ev.index, function: { arguments: ev.arguments } },
          ],
        });
      }
      if (ev.type === "done") {
        if (this.emittedDone) return "";
        this.emittedDone = true;
        const pre = this.started
          ? ""
          : this.chatChunk({ role: "assistant", content: "" });
        this.started = true;
        const u = {
          prompt_tokens: this.usage.input,
          completion_tokens: this.usage.output,
          total_tokens: this.usage.input + this.usage.output,
        };
        return (
          pre +
          this.chatChunk({}, mapFinishToChat(ev.finishReason), { usage: u }) +
          "data: [DONE]\n\n"
        );
      }
      return "";
    }

    if (P === "anthropic") {
      const ensureStart = () => {
        if (this.started) return "";
        this.started = true;
        if (!this.msgId) this.msgId = `msg_${Date.now().toString(36)}`;
        return this.sse({
          type: "message_start",
          message: {
            id: this.msgId,
            type: "message",
            role: "assistant",
            content: [],
            model: this.model,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: this.usage.input, output_tokens: 0 },
          },
        });
      };
      if (ev.type === "start") {
        this.msgId = ev.id || this.msgId;
        if (ev.usage?.input) this.usage.input = ev.usage.input;
        return ensureStart();
      }
      let s = ensureStart();
      if (ev.type === "reasoning_delta") {
        if (this.toolBlockIds.size) s += this.anthropicCloseOpenBlocks();
        if (!this.openBlocks.has("thinking")) {
          if (this.openBlocks.has("text"))
            s += this.anthropicCloseOpenBlocks("thinking");
          const idx = this.nextBlockIndex++;
          this.openBlocks.set("thinking", idx);
          s += this.sse({
            type: "content_block_start",
            index: idx,
            content_block: { type: "thinking", thinking: "" },
          });
        }
        s += this.sse({
          type: "content_block_delta",
          index: this.openBlocks.get("thinking")!,
          delta: { type: "thinking_delta", thinking: ev.text },
        });
      } else if (ev.type === "text_delta") {
        if (this.toolBlockIds.size) s += this.anthropicCloseOpenBlocks();
        if (!this.openBlocks.has("text")) {
          if (this.openBlocks.has("thinking"))
            s += this.anthropicCloseOpenBlocks("text");
          const idx = this.nextBlockIndex++;
          this.openBlocks.set("text", idx);
          s += this.sse({
            type: "content_block_start",
            index: idx,
            content_block: { type: "text", text: "" },
          });
        }
        s += this.sse({
          type: "content_block_delta",
          index: this.openBlocks.get("text")!,
          delta: { type: "text_delta", text: ev.text },
        });
      } else if (ev.type === "tool_start") {
        if (!this.toolBlockIds.has(ev.index)) {
          s += this.anthropicCloseOpenBlocks();
          const bIdx = this.nextBlockIndex++;
          this.toolBlockIds.set(ev.index, bIdx);
          s += this.sse({
            type: "content_block_start",
            index: bIdx,
            content_block: {
              type: "tool_use",
              id: ev.id,
              name: ev.name,
              input: {},
            },
          });
        }
      } else if (ev.type === "tool_args_delta") {
        const bIdx = this.toolBlockIds.get(ev.index);
        if (bIdx !== undefined)
          s += this.sse({
            type: "content_block_delta",
            index: bIdx,
            delta: { type: "input_json_delta", partial_json: ev.arguments },
          });
      } else if (ev.type === "done") {
        if (this.emittedDone) return "";
        this.emittedDone = true;
        s += this.anthropicCloseOpenBlocks();
        s += this.sse({
          type: "message_delta",
          delta: {
            stop_reason: mapFinishToAnthropic(ev.finishReason),
            stop_sequence: null,
          },
          usage: { output_tokens: this.usage.output },
        });
        s += this.sse({ type: "message_stop" });
      }
      return s;
    }

    if (P === "responses") {
      if (!this.msgId) this.msgId = "resp_petrel";
      const rid = this.msgId;
      if (ev.type === "start") {
        if (ev.id) this.msgId = ev.id;
        return this.sse({
          type: "response.created",
          response: {
            id: this.msgId,
            object: "response",
            created_at: Math.floor(Date.now() / 1000),
            status: "in_progress",
            model: this.model,
            output: [],
          },
        });
      }
      let s = "";
      const closeText = () => {
        if (!this.resTextOpen) return "";
        this.resTextOpen = false;
        const item = {
          type: "message",
          id: this.resTextItemId,
          role: "assistant",
          status: "completed",
          content: [
            { type: "output_text", text: this.resTextBuf, annotations: [] },
          ],
        };
        return (
          this.sse({
            type: "response.output_text.done",
            output_index: this.resTextIndex,
            content_index: 0,
            item_id: this.resTextItemId,
            text: this.resTextBuf,
          }) +
          this.sse({
            type: "response.output_item.done",
            output_index: this.resTextIndex,
            item,
          })
        );
      };
      if (ev.type === "text_delta") {
        if (!this.resTextOpen) {
          this.resTextOpen = true;
          this.resTextItemId = `${rid}_item_${this.nextResIndex}`;
          this.resTextIndex = this.nextResIndex++;
          s += this.sse({
            type: "response.output_item.added",
            output_index: this.resTextIndex,
            item: {
              type: "message",
              id: this.resTextItemId,
              role: "assistant",
              status: "in_progress",
              content: [],
            },
          });
        }
        this.resTextBuf += ev.text;
        s += this.sse({
          type: "response.output_text.delta",
          output_index: this.resTextIndex,
          content_index: 0,
          item_id: this.resTextItemId,
          delta: ev.text,
        });
      } else if (ev.type === "reasoning_delta") {
        s += this.sse({
          type: "response.reasoning_summary_text.delta",
          output_index: this.resTextIndex >= 0 ? this.resTextIndex : 0,
          summary_index: 0,
          item_id: `${rid}_rs`,
          delta: ev.text,
        });
      } else if (ev.type === "tool_start") {
        s += closeText();
        const outIndex = this.nextResIndex++;
        this.resTools.set(ev.index, {
          id: ev.id,
          name: ev.name,
          args: "",
          outIndex,
        });
        s += this.sse({
          type: "response.output_item.added",
          output_index: outIndex,
          item: {
            type: "function_call",
            id: ev.id,
            call_id: ev.id,
            name: ev.name,
            arguments: "",
          },
        });
      } else if (ev.type === "tool_args_delta") {
        const t = this.resTools.get(ev.index);
        if (t) {
          t.args += ev.arguments;
          s += this.sse({
            type: "response.function_call_arguments.delta",
            output_index: t.outIndex,
            item_id: t.id,
            delta: ev.arguments,
          });
        }
      } else if (ev.type === "done") {
        if (this.emittedDone) return "";
        this.emittedDone = true;
        s += closeText();
        const items: AnyObj[] = [];
        if (this.resTextItemId)
          items.push({
            type: "message",
            id: this.resTextItemId,
            role: "assistant",
            status: "completed",
            content: [
              { type: "output_text", text: this.resTextBuf, annotations: [] },
            ],
          });
        for (const t of [...this.resTools.values()].sort(
          (a, b) => a.outIndex - b.outIndex,
        )) {
          items.push({
            type: "function_call",
            id: t.id,
            call_id: t.id,
            name: t.name,
            arguments: t.args || "{}",
            status: "completed",
          });
          s += this.sse({
            type: "response.function_call_arguments.done",
            output_index: t.outIndex,
            item_id: t.id,
            arguments: t.args || "{}",
          });
          s += this.sse({
            type: "response.output_item.done",
            output_index: t.outIndex,
            item: {
              type: "function_call",
              id: t.id,
              call_id: t.id,
              name: t.name,
              arguments: t.args || "{}",
              status: "completed",
            },
          });
        }
        s += this.sse({
          type: "response.completed",
          response: {
            id: rid,
            object: "response",
            created_at: Math.floor(Date.now() / 1000),
            status: "completed",
            model: this.model,
            output: items,
            usage: {
              input_tokens: this.usage.input,
              output_tokens: this.usage.output,
              total_tokens: this.usage.input + this.usage.output,
            },
          },
        });
      }
      return s;
    }

    // gemini
    if (ev.type === "text_delta")
      return this.sse({
        candidates: [
          { content: { role: "model", parts: [{ text: ev.text }] } },
        ],
      });
    if (ev.type === "tool_end")
      return this.sse({
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                { functionCall: { name: ev.name, args: ev.input ?? {} } },
              ],
            },
          },
        ],
      });
    if (ev.type === "done") {
      if (this.emittedDone) return "";
      this.emittedDone = true;
      return this.sse({
        candidates: [
          {
            finishReason: ev.finishReason === "length" ? "MAX_TOKENS" : "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: this.usage.input,
          candidatesTokenCount: this.usage.output,
          totalTokenCount: this.usage.input + this.usage.output,
        },
      });
    }
    return "";
  }
}

// Convert one client-format event object (for middleware onEvent) back to SSE wire text.
export function clientEventToWire(payload: AnyObj, protocol: Protocol): string {
  if (payload === null || payload === undefined) return "";
  if (protocol === "anthropic" || protocol === "responses")
    return `event: ${payload.type || "message"}\ndata: ${JSON.stringify(payload)}\n\n`;
  return `data: ${JSON.stringify(payload)}\n\n`;
}

// Convert a canonical event into client-protocol event JSON for middleware onEvent.
export function canonToClientEvent(
  ev: CanonEvent,
  protocol: Protocol,
  model: string,
): AnyObj | null {
  if (protocol === "chat") {
    if (ev.type === "text_delta")
      return {
        object: "chat.completion.chunk",
        model,
        choices: [{ index: 0, delta: { content: ev.text } }],
      };
    if (ev.type === "reasoning_delta")
      return {
        object: "chat.completion.chunk",
        model,
        choices: [{ index: 0, delta: { reasoning_content: ev.text } }],
      };
    if (ev.type === "tool_args_delta")
      return {
        object: "chat.completion.chunk",
        model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                { index: ev.index, function: { arguments: ev.arguments } },
              ],
            },
          },
        ],
      };
    return null;
  }
  if (protocol === "anthropic") {
    if (ev.type === "text_delta")
      return {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: ev.text },
      };
    if (ev.type === "reasoning_delta")
      return {
        type: "content_block_delta",
        index: 0,
        delta: { type: "thinking_delta", thinking: ev.text },
      };
    if (ev.type === "tool_args_delta")
      return {
        type: "content_block_delta",
        index: ev.index,
        delta: { type: "input_json_delta", partial_json: ev.arguments },
      };
    return null;
  }
  if (protocol === "responses") {
    if (ev.type === "text_delta")
      return { type: "response.output_text.delta", delta: ev.text };
    return null;
  }
  if (ev.type === "text_delta")
    return { candidates: [{ content: { parts: [{ text: ev.text }] } }] };
  return null;
}

export function clientEventBackToCanon(
  obj: AnyObj,
  fallback: CanonEvent,
): CanonEvent {
  try {
    if (fallback.type === "text_delta") {
      const t =
        obj?.choices?.[0]?.delta?.content ??
        obj?.delta?.text ??
        obj?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof t === "string") return { type: "text_delta", text: t };
    }
    if (fallback.type === "reasoning_delta") {
      const t =
        obj?.choices?.[0]?.delta?.reasoning_content ?? obj?.delta?.thinking;
      if (typeof t === "string") return { type: "reasoning_delta", text: t };
    }
    if (fallback.type === "tool_args_delta") {
      const t =
        obj?.choices?.[0]?.delta?.tool_calls?.[0]?.function?.arguments ??
        obj?.delta?.partial_json;
      if (typeof t === "string")
        return { type: "tool_args_delta", index: fallback.index, arguments: t };
    }
  } catch {}
  return fallback;
}

// Resolve protocol/base/apiId across both config Model (provider:{npm,api}) and OpenCode Model (api:{id,url,npm}).
export function modelWire(m: any): { npm?: string; baseUrl?: string; apiId?: string } {
  const apiObj = m && m.api && typeof m.api === 'object' ? m.api : null
  const npm = apiObj?.npm || m?.npm || m?.provider?.npm || undefined
  const baseUrl = m?.provider?.api || apiObj?.url || (typeof m?.api === 'string' && /^https?:\/\//.test(m.api) ? m.api : undefined)
  const apiId = apiObj?.id || m?.id
  return { npm, baseUrl, apiId }
}
