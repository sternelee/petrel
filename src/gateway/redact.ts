import type { IRRequest, RedactSettings } from "../types";

// Reversible placeholder convention: {{KIND_xxxxxxxx}} (base32 lowercase suffix).
const PLACEHOLDER_RE = /\{\{[A-Z][A-Z0-9_]*_[a-z2-7]{8}\}\}/g;
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

interface RuleDef {
  kind: string;
  category: "secret" | "personal" | "custom" | "word";
  pattern: string;
  flags?: string;
}

const SECRET_RULES: RuleDef[] = [
  {
    kind: "SECRET",
    category: "secret",
    pattern: `-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----`,
  },
  {
    kind: "API_KEY",
    category: "secret",
    pattern: `\\bsk-(?:ant-[A-Za-z0-9_-]{20,}|or-[A-Za-z0-9-]{20,}|proj-[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{24,})\\b`,
  },
  {
    kind: "API_KEY",
    category: "secret",
    pattern: `\\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\\b|\\bgithub_pat_[A-Za-z0-9_]{30,}\\b`,
  },
  { kind: "API_KEY", category: "secret", pattern: `\\bAKIA[0-9A-Z]{16}\\b` },
  {
    kind: "API_KEY",
    category: "secret",
    pattern: `\\bAIza[A-Za-z0-9_-]{35}\\b`,
  },
  {
    kind: "TOKEN",
    category: "secret",
    pattern: `\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b`,
  },
  {
    kind: "TOKEN",
    category: "secret",
    pattern: `\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b`,
  },
  {
    kind: "SECRET",
    category: "secret",
    pattern: `(?:api[_-]?key|apikey|secret|access[_-]?token|auth[_-]?token|password|passwd)\\s*["']?\\s*[:=]\\s*["']([^\\s"'\\]{6,})["']`,
  },
];

const PERSONAL_RULES: RuleDef[] = [
  {
    kind: "EMAIL",
    category: "personal",
    pattern: `\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b`,
  },
  {
    kind: "PHONE",
    category: "personal",
    pattern: `(?<![\\d])1[3-9]\\d{9}(?![\\d])|(?<![\\w])\\+?1?[-.\\s]?\\(?\\d{3}\\)?[-.\\s]\\d{3}[-.\\s]\\d{4}(?![\\w])`,
  },
  { kind: "CARD", category: "personal", pattern: `\\b(?:\\d[ -]*?){13,16}\\b` },
  {
    kind: "IP",
    category: "personal",
    pattern: `\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b`,
  },
  {
    kind: "CN_ID",
    category: "personal",
    pattern: `\\b[1-9]\\d{5}(?:19|20)\\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])\\d{3}[0-9Xx]\\b`,
  },
];

function base32_8(hex: string): string {
  // convert first 5 bytes (40 bits) of hex sha into 8 base32 chars
  const bytes: number[] = [];
  for (let i = 0; i < 10; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out.slice(0, 8);
}

export class Masker {
  private forward = new Map<string, string>(); // placeholder -> original
  private reverse = new Map<string, string>(); // original -> placeholder
  private counter = 0;
  readonly wanted: boolean;

  constructor(
    private settings: RedactSettings,
    force = false,
  ) {
    const active = settings.enabled || force;
    this.secrets = active && (settings.secrets || force);
    this.personal = active && (settings.personal || force);
    this.wanted =
      this.secrets ||
      this.personal ||
      (active && settings.words.length > 0) ||
      (active && settings.rules.length > 0);
    this.active = active;
  }

  private active: boolean;
  private secrets: boolean;
  private personal: boolean;

  private hash(value: string): string {
    // FNV-1a 64-bit-like dual hash -> hex, fast and deterministic per isolate.
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < value.length; i++) {
      const c = value.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    const hex =
      h1.toString(16).padStart(8, "0") +
      h2.toString(16).padStart(8, "0") +
      (++this.counter & 0xffff).toString(16);
    return hex;
  }

  private tagFor(kind: string, value: string): string {
    const existing = this.reverse.get(value);
    if (existing) return existing;
    const hex = this.hash(value) + value.length.toString(16);
    const tag = `{{${kind}_${base32_8(hex)}}}`;
    this.reverse.set(value, tag);
    this.forward.set(tag, value);
    return tag;
  }

  maskText(text: string): string {
    if (!this.wanted || !text) return text;
    let out = text;
    const allow = this.settings.allow.filter(Boolean);
    const hits: { start: number; end: number; value: string; kind: string }[] =
      [];
    const collect = (re: RegExp, kind: string, group = 0) => {
      for (const m of text.matchAll(re)) {
        const full = m[0];
        if (!full) continue;
        const val = group && m[group] !== undefined ? m[group] : full;
        if (val.length < 3) continue;
        if (allow.some((a) => val.includes(a) || val === a)) continue;
        const start =
          group && m[group] !== undefined
            ? m.index! + m[0].indexOf(val)
            : m.index!;
        hits.push({ start, end: start + val.length, value: val, kind });
      }
    };
    const compile = (pattern: string, flags?: string) => {
      try {
        return new RegExp(
          pattern,
          (flags || "").includes("g") ? flags : `${flags || ""}g`,
        );
      } catch {
        return null;
      }
    };
    for (const r of SECRET_RULES) {
      if (!this.secrets) break;
      const re = compile(r.pattern);
      if (re) collect(re, r.kind, r.pattern.includes("([^") ? 1 : 0);
    }
    if (this.personal) {
      for (const r of PERSONAL_RULES) {
        const re = compile(r.pattern);
        if (re) collect(re, r.kind);
      }
    }
    if (this.active) {
      for (const w of this.settings.words) {
        if (!w) continue;
        const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        collect(re, "WORD");
      }
      for (const r of this.settings.rules) {
        if (r.enabled === false) continue;
        const re = compile(r.pattern, r.flags);
        if (re) collect(re, r.kind || "CUSTOM");
      }
    }
    hits.sort(
      (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start),
    );
    const parts: string[] = [];
    let cursor = 0;
    for (const h of hits) {
      if (h.start < cursor) continue;
      parts.push(text.slice(cursor, h.start));
      parts.push(this.tagFor(h.kind, h.value));
      cursor = h.end;
    }
    parts.push(text.slice(cursor));
    out = parts.join("");
    return out;
  }

  restoreText(text: string): string {
    if (!this.forward.size || !text) return text;
    return text.replace(PLACEHOLDER_RE, (m) => this.forward.get(m) ?? m);
  }

  maskRequest(ir: IRRequest): IRRequest {
    if (!this.wanted) return ir;
    const mask = (s: string) => this.maskText(s);
    const clone: IRRequest = structuredClone(ir);
    clone.system = mask(clone.system);
    for (const msg of clone.messages) {
      for (const p of msg.parts) {
        if (p.type === "text") p.text = mask(p.text);
        else if (p.type === "tool_result") p.content = mask(p.content);
        else if (p.type === "tool_use" && typeof p.input === "string")
          p.input = mask(p.input);
        else if (
          p.type === "tool_use" &&
          p.input &&
          typeof p.input === "object"
        ) {
          p.input = JSON.parse(mask(JSON.stringify(p.input)));
        }
      }
    }
    return clone;
  }

  restorer(): StreamRestorer {
    return new StreamRestorer((s) => this.restoreText(s));
  }
}

// Holds back trailing partial placeholders (e.g. "{{API_KEY_ab") across streamed deltas.
export class StreamRestorer {
  private tail = "";
  constructor(private restore: (s: string) => string) {}

  push(delta: string, flush = false): string {
    const text = this.tail + delta;
    this.tail = "";
    if (flush) return this.restore(text);
    // Hold back from the last '{{' (or a trailing lone '{') that could become a placeholder.
    let holdFrom = -1;
    const lastDouble = text.lastIndexOf("{{");
    if (
      lastDouble !== -1 &&
      text.length - lastDouble <= 34 &&
      !text.slice(lastDouble).includes("}}")
    ) {
      holdFrom = lastDouble;
    } else if (text.endsWith("{")) {
      holdFrom = text.length - 1;
    }
    const emitPart = holdFrom === -1 ? text : text.slice(0, holdFrom);
    if (holdFrom !== -1) this.tail = text.slice(holdFrom);
    return this.restore(emitPart);
  }

  finish(): string {
    const t = this.tail;
    this.tail = "";
    return this.restore(t);
  }
}
