import { describe, expect, test } from "bun:test";
import { Masker, StreamRestorer } from "../src/gateway/redact";
import {
  aggregateEvents,
  buildClientResponse,
  buildUpstreamBody,
  canonToClientEvent,
  clientEventBackToCanon,
  parseProtocolBody,
  parseUpstreamResponse,
  UpstreamStreamParser,
  ClientStreamEncoder,
} from "../src/gateway/protocols";
import type { CanonEvent } from "../src/types";

const REDACT = {
  enabled: true,
  secrets: true,
  personal: true,
  words: ["ProjectXConfidential"],
  allow: ["public@example.com"],
  rules: [{ kind: "CUSTOM", pattern: "ticket-\\d{4}", enabled: true }],
};

describe("redaction (脱敏)", () => {
  test("masks secrets, personal info, words & custom rules and restores them", () => {
    const m = new Masker(REDACT);
    const sk = "sk-" + "TestSecret1234567890AbCdEfGh";
    const input = `Use ${sk} mail secret@corp.cn or public@example.com word ProjectXConfidential ticket-1234`;
    const masked = m.maskText(input);
    expect(masked).not.toContain(sk);
    expect(masked).not.toContain("secret@corp.cn");
    expect(masked).not.toContain("ProjectXConfidential");
    expect(masked).not.toContain("ticket-1234");
    expect(masked).toContain("public@example.com"); // allowlist respected
    expect(masked).toContain("API_KEY_");
    expect(m.restoreText(masked)).toBe(input);
  });

  test("restores placeholders split across streamed chunks", () => {
    const m = new Masker(REDACT);
    const sk = "sk-" + "AnotherSecret9876543210ZYX";
    const original = `token ${sk} end`;
    const masked = m.maskText(original);
    expect(masked.includes(sk)).toBe(false);
    const r = m.restorer();
    let out = "";
    for (const ch of masked) out += r.push(ch);
    out += r.finish();
    expect(out).toBe(original);
  });

  test("masks request IR text fields only", () => {
    const m = new Masker(REDACT);
    const ir = parseProtocolBody("chat", {
      model: "p/m",
      messages: [{ role: "user", content: "mail me at secret@corp.cn" }],
    });
    const masked = m.maskRequest(ir);
    expect(masked.messages[0].parts[0]).toMatchObject({ type: "text" });
    expect((masked.messages[0].parts[0] as any).text).toContain("EMAIL_");
  });
});

describe("protocol conversion", () => {
  test("anthropic tool result + tools -> chat body -> anthropic tool_use response", () => {
    const ir = parseProtocolBody("anthropic", {
      model: "p/m",
      system: "be helpful",
      max_tokens: 100,
      stream: true,
      messages: [
        { role: "user", content: "weather?" },
        {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "t1",
              name: "get_weather",
              input: { city: "SH" },
            },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "t1", content: "sunny" },
          ],
        },
      ],
      tools: [
        {
          name: "get_weather",
          input_schema: {
            type: "object",
            properties: { city: { type: "string" } },
          },
        },
      ],
    });
    expect(ir.system).toBe("be helpful");
    const chatBody = buildUpstreamBody(ir, "chat", "gpt-x") as any;
    expect(chatBody.model).toBe("gpt-x");
    expect(
      chatBody.messages.some(
        (m: any) =>
          m.role === "tool" && m.tool_call_id === "t1" && m.content === "sunny",
      ),
    ).toBe(true);
    expect(chatBody.tools[0].function.name).toBe("get_weather");

    const parsed = parseUpstreamResponse(
      "chat",
      {
        id: "c1",
        model: "gpt-x",
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_9",
                  type: "function",
                  function: { name: "get_weather", arguments: '{"city":"BJ"}' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 20, completion_tokens: 8 },
      },
      "gpt-x",
    );
    const anth = buildClientResponse(
      { ...parsed, model: "p/m" },
      "anthropic",
    ) as any;
    expect(anth.type).toBe("message");
    expect(anth.stop_reason).toBe("tool_use");
    expect(anth.content[0]).toMatchObject({
      type: "tool_use",
      id: "call_9",
      name: "get_weather",
    });
  });

  test("gemini and responses requests convert to IR cleanly", () => {
    const g = parseProtocolBody("gemini", {
      systemInstruction: { parts: [{ text: "sys" }] },
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      generationConfig: { maxOutputTokens: 64 },
    });
    expect(g.system).toBe("sys");
    expect(g.max_tokens).toBe(64);
    const r = parseProtocolBody("responses", {
      model: "gpt-5",
      instructions: "inst",
      input: [
        { role: "user", content: [{ type: "input_text", text: "hello" }] },
      ],
      max_output_tokens: 50,
    });
    expect(r.system).toBe("inst");
    expect(r.messages[0].parts[0]).toMatchObject({ text: "hello" });
  });
});

describe("streaming SSE encoders", () => {
  const upstreamChunks: any[] = [
    { id: "c1", choices: [{ delta: { role: "assistant", content: null } }] },
    { id: "c1", choices: [{ delta: { content: "Thinking " } }] },
    {
      id: "c1",
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                function: { name: "f", arguments: "" },
              },
            ],
          },
        },
      ],
    },
    {
      id: "c1",
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, function: { arguments: '{"a":' } }],
          },
        },
      ],
    },
    {
      id: "c1",
      choices: [
        {
          delta: { tool_calls: [{ index: 0, function: { arguments: "1}" } }] },
        },
      ],
    },
    {
      id: "c1",
      choices: [{ delta: {}, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
    },
  ];

  test("anthropic SSE closes tool blocks and emits valid sequence", () => {
    const parser = new UpstreamStreamParser("chat", "m1");
    const enc = new ClientStreamEncoder("anthropic", "m1");
    let wire = "";
    for (const c of upstreamChunks) wire += enc.feed(parser.feed(c));
    wire += enc.finish();
    const blocks: any[] = [];
    for (const line of wire.split("\n"))
      if (line.startsWith("data: ")) blocks.push(JSON.parse(line.slice(6)));
    const starts = blocks.filter((b) => b.type === "content_block_start");
    const stops = blocks.filter((b) => b.type === "content_block_stop");
    expect(starts.length).toBe(2); // text + tool_use
    expect(stops.length).toBe(starts.length);
    expect(new Set(stops.map((s) => s.index)).size).toBe(starts.length);
    expect(blocks.at(-1)).toMatchObject({ type: "message_stop" });
  });

  test("responses SSE aggregates text and tool calls into response.completed.output", () => {
    const parser = new UpstreamStreamParser("chat", "m1");
    const enc = new ClientStreamEncoder("responses", "m1");
    let wire = "";
    for (const c of [...upstreamChunks.slice(0, 2), ...upstreamChunks.slice(2)])
      wire += enc.feed(parser.feed(c));
    wire += enc.finish();
    let completed: any = null;
    for (const line of wire.split("\n")) {
      if (
        line.startsWith("data: ") &&
        JSON.parse(line.slice(6)).type === "response.completed"
      )
        completed = JSON.parse(line.slice(6));
    }
    expect(completed).toBeTruthy();
    expect(completed.response.output.length).toBe(2); // message + function_call
    expect(completed.response.output[0].content[0].text).toBe("Thinking ");
    expect(completed.response.output[1]).toMatchObject({
      type: "function_call",
      name: "f",
      arguments: '{"a":1}',
    });
    expect(completed.response.usage.input_tokens).toBe(5);
  });

  test("middleware onEvent text edit maps back to canonical delta", () => {
    const ev: CanonEvent = { type: "text_delta", text: "hello" };
    const clientObj = canonToClientEvent(ev, "chat", "m")!;
    clientObj.choices[0].delta.content = "HELLO";
    expect(clientEventBackToCanon(clientObj, ev)).toEqual({
      type: "text_delta",
      text: "HELLO",
    });
    expect(aggregateEvents([ev], "m").parts[0]).toMatchObject({
      text: "hello",
    });
  });
});
