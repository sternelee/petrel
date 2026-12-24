import { describe, expect, test } from "bun:test";
import {
  classifyModel,
  contextLabel,
  latestByFamily,
  matchesModelPattern,
  modelFamily,
  parseModelsResponse,
} from "../src/models/catalog";

describe("model catalog classification & patterns", () => {
  test("classifies family, categories and compact context label", () => {
    expect(contextLabel(1_048_576)).toBe("1M");
    expect(contextLabel(200000)).toBe("200K");
    const glm = classifyModel({ id: "glm-4.7", reasoning: true });
    expect(glm.family).toBe("glm");
    expect(glm.categories).toContain("推理");
    const flash = classifyModel({ id: "gemini-2.5-flash" });
    expect(flash.family).toBe("gemini-flash");
    expect(flash.categories).toContain("多模态");
    expect(modelFamily("claude-sonnet-4-5")).toBe("claude-sonnet");
  });

  test("latestByFamily picks highest version model per family", () => {
    const latest = latestByFamily([
      { id: "glm-4.6" },
      { id: "glm-4.7" },
      { id: "glm-5.3-flash" },
      { id: "glm-5.4" },
      { id: "deepseek-chat" },
      { id: "deepseek-reasoner" },
    ]).map((m) => m.id);
    expect(latest).toContain("glm-5.4");
    expect(latest).not.toContain("glm-4.7");
    expect(latest).toContain("deepseek-reasoner");
    expect(
      latest.filter((x) => x.startsWith("glm") && !x.includes("flash")).length,
    ).toBe(1);
  });

  test("glob, regex and substring patterns", () => {
    expect(matchesModelPattern("*glm*", "glm-5.4")).toBe(true);
    expect(matchesModelPattern("*flash*", "glm-5.4")).toBe(false);
    expect(matchesModelPattern("re:^glm-\\d", "glm-4.7")).toBe(true);
    expect(matchesModelPattern("re:[invalid", "anything")).toBe(false);
    expect(matchesModelPattern("sonnet", "anthropic/claude-sonnet-4-5")).toBe(
      true,
    );
  });

  test("parses OpenAI, Anthropic and Gemini /models payloads", () => {
    const oa = parseModelsResponse("chat", {
      data: [
        {
          id: "glm-5.4",
          context_length: 1048576,
          pricing: { prompt: "0.000003", completion: "0.000012" },
        },
      ],
    });
    expect(oa[0].id).toBe("glm-5.4");
    expect(oa[0].limit?.context).toBe(1048576);
    expect(oa[0].cost?.input).toBe(3);

    const an = parseModelsResponse("anthropic", {
      data: [
        {
          id: "claude-sonnet-4-5",
          display_name: "Claude Sonnet 4.5",
          max_input_tokens: 200000,
        },
      ],
    });
    expect(an[0].name).toBe("Claude Sonnet 4.5");
    expect(an[0].limit?.context).toBe(200000);

    const gm = parseModelsResponse("gemini", {
      models: [
        {
          name: "models/gemini-2.5-flash",
          displayName: "Gemini 2.5 Flash",
          inputTokenLimit: 1048576,
        },
      ],
    });
    expect(gm[0].id).toBe("gemini-2.5-flash");
    expect(gm[0].limit?.context).toBe(1048576);
  });
});
