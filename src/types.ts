export type Protocol = "chat" | "anthropic" | "responses" | "gemini";

export interface ModelInfo {
  id: string;
  name?: string;
  npm?: string;
  api?: string;
  reasoning?: boolean;
  tool_call?: boolean;
  limit?: { context?: number; output?: number; input?: number };
  modalities?: { input?: string[]; output?: string[] };
  cost?: {
    input?: number;
    output?: number;
    cache_read?: number;
    cache_write?: number;
  };
  disabled?: boolean;
  free?: boolean;
  tag?: string;
  /** Credits multiplier a request costs (e.g. Factory 4x, 1.6x); 0/undefined = not listed */
  rate?: number;
  /** Rate before a discount running now, shown struck through when greater than rate */
  rateWas?: number;
  /** What the model makes/serves: image | video | speech | transcription | embedding | rerank; empty = chat */
  kind?: string;
  /** Effective kind computed by classification (display only) */
  effectiveKind?: string;
  /** Native gateway endpoint paths advertised in /v1/models */
  native_endpoints?: string[];
  provider?: { npm?: string; api?: string };
  [k: string]: unknown;
}

export interface ProviderRow {
  id: string;
  name: string;
  kind: "chat" | "anthropic" | "responses" | "gemini" | "plugin";
  base_url: string;
  npm: string;
  plugin_id: string | null;
  icon?: string;
  models: ModelInfo[];
  headers: Record<string, string>;
  options: Record<string, unknown>;
  enabled: boolean;
  created_at: number;
}

export interface KeyRow {
  id: string;
  provider_id: string;
  label: string;
  secret: string; // plaintext api key or JSON auth object for plugin/oauth
  auth_type: "api" | "oauth" | "plugin";
  enabled: boolean;
  weight: number;
  priority: number;
  metadata: Record<string, unknown>;
  cooldown_until: number;
  created_at: number;
}

export interface GroupRow {
  id: string;
  name: string;
  models: string[]; // provider/model refs, bare model names, or group/<id>
  routing: string; // order | round-robin | random | weight | least-tokens | <plugin>/<strategy>
  options: Record<string, unknown>;
  enabled: boolean;
  created_at: number;
}

export interface GatewayKeyRow {
  id: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  enabled: boolean;
  models: string[]; // allowed patterns, empty = all
  redact: boolean; // force redaction even when global switch is off
  rate_limit_rpm: number;
  quota_tokens: number; // 0 = unlimited
  used_tokens: number;
  created_at: number;
  key?: string; // only returned on creation
}

export interface RedactRule {
  id?: string;
  kind: string;
  pattern: string;
  flags?: string;
  replacement?: string;
  enabled?: boolean;
}

export interface RedactSettings {
  enabled: boolean;
  secrets: boolean;
  personal: boolean;
  words: string[];
  allow: string[];
  rules: RedactRule[];
}

export interface UsageRow {
  ts: number;
  gateway_key_id: string;
  provider_id: string;
  key_id: string;
  account_label: string;
  model: string;
  requested_model: string;
  protocol: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost: number;
  ms: number;
  ttft_ms: number;
  status: number;
  error_type: string;
  redacted: number;
  stream: number;
}

export interface UsageTokens {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}

// Canonical intermediate representation for cross-protocol translation.
export type IRPart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "image"; url?: string; mediaType?: string; data?: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      toolUseId: string;
      content: string;
      isError?: boolean;
    };

export interface IRMessage {
  role: "user" | "assistant" | "tool";
  parts: IRPart[];
}

export interface IRRequest {
  model: string;
  apiModel?: string;
  system: string;
  messages: IRMessage[];
  tools?: { name: string; description?: string; input_schema: unknown }[];
  tool_choice?: unknown;
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string[];
  stream: boolean;
  reasoning?: unknown;
  extra?: Record<string, unknown>;
}

export interface IRResponse {
  id: string;
  model: string;
  parts: IRPart[];
  finishReason: string;
  usage: UsageTokens;
}

export type CanonEvent =
  | { type: "start"; id: string; model: string; usage?: Partial<UsageTokens> }
  | { type: "reasoning_delta"; text: string }
  | { type: "text_delta"; text: string }
  | { type: "tool_start"; index: number; id: string; name: string }
  | { type: "tool_args_delta"; index: number; id?: string; arguments: string }
  | {
      type: "tool_end";
      index: number;
      id: string;
      name: string;
      input: unknown;
    }
  | { type: "usage"; usage: Partial<UsageTokens> }
  | { type: "done"; finishReason: string };
